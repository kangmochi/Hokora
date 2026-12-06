// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ICCA, IERC20Minimal} from "./interfaces/ICCA.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {SafeERC20Lite} from "./SafeERC20Lite.sol";
import {IPermit2} from "permit2/src/interfaces/IPermit2.sol";

/// @title BidPod
/// @notice Escrow + CCA interaction for exactly one bid. Deployed as an EIP-1167 minimal proxy by
///         {CCABidVaultFactory}, initialized atomically by the registry.
///
/// @dev Design rules this contract enforces (see docs/DECISIONS.md):
///      - The pod is the CCA bid `owner`, so every CCA payout lands here and nowhere else.
///      - The pod never computes fills. `tokensFilled` is read once, after exit and before claim,
///        purely to verify what settlement owes the current claim holder.
///      - Any outsider may trigger exit/claim on the CCA; that cannot move value off the pod.
///      - Only the registry can finalize, and only after the CCA allows a claim/refund.
contract BidPod {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;

    error OnlyRegistry();
    error AlreadyInitialized();
    error NotInitialized();
    error AlreadyExited();
    error AlreadyFinalized();
    error NotExited();
    error FinalizeTooEarly();
    error BidAlreadyWithdrawn();
    error InvalidBidOwner();
    error NothingToSweep();

    /// @notice The registry that owns this pod's lifecycle.
    address public registry;
    address public cca;
    IERC20Minimal public currency; // address(0) => native ETH
    uint256 public tokenId;
    uint256 public bidId;

    bool public exited;
    bool public finalized;
    bool public bidSubmitted;

    /// @notice `tokensFilled` as the CCA reported it during exit. Verification data only.
    uint256 public cachedTokensFilled;
    /// @notice Currency the CCA refunded to the pod at exit.
    uint256 public cachedRefund;

    modifier onlyRegistry() {
        if (msg.sender != registry) revert OnlyRegistry();
        _;
    }

    constructor() {
        registry = address(1);
    }

    /// @notice Accepts the currency escrow from the registry and refunds from the CCA.
    /// @dev Both calls are expected; nothing else may send value here.
    receive() external payable {
        if (msg.sender != registry && msg.sender != cca) revert OnlyRegistry();
    }

    /// @notice Explicit escrow entrypoint used by the registry (clearer than a bare value send).
    function depositNative() external payable {
        if (msg.sender != registry) revert OnlyRegistry();
    }

    /// @notice Called once by the registry right after cloning.
    function initialize(address registry_, address cca_, address currency_, uint256 tokenId_, uint256 bidId_)
        external
    {
        if (registry != address(0)) revert AlreadyInitialized();
        if (registry_ == address(0) || cca_ == address(0)) revert NotInitialized();
        registry = registry_;
        cca = cca_;
        currency = IERC20Minimal(currency_);
        tokenId = tokenId_;
        bidId = bidId_;
    }

    /// @notice Submit the seller's bid with this pod as the CCA owner.
    /// @dev Caller must have funded this contract before the call (native value or ERC20 transfer).
    ///      ERC20 bids approve Permit2, then authorize the CCA to pull through Permit2.
    ///      Reverts if the bid was already submitted.
    function submitWrappedBid(uint256 maxPriceQ96, uint128 amount, bytes calldata hookData)
        external
        onlyRegistry
        returns (uint256)
    {
        if (bidSubmitted) revert BidAlreadyWithdrawn();
        bidSubmitted = true;
        if (address(currency) == address(0)) {
            bidId = ICCA(cca).submitBid{value: amount}(maxPriceQ96, amount, address(this), hookData);
        } else {
            SafeERC20Lite.safeApprove(address(currency), PERMIT2, amount);
            IPermit2(PERMIT2).approve(
                address(currency), cca, uint160(amount), uint48(block.timestamp + 1 hours)
            );
            bidId = ICCA(cca).submitBid(maxPriceQ96, amount, address(this), hookData);
        }
        if (ICCA(cca).bids(bidId).owner != address(this)) revert InvalidBidOwner();
        return bidId;
    }

    /// @notice Exit the CCA position, or record an exit someone else already performed.
    /// @dev Registry-only: an outsider must not be able to flip `exited` and strand the claim.
    ///      Griefing is handled instead: if the CCA already shows a non-zero `exitedBlock`
    ///      (an outsider called exitBid/exitPartiallyFilledBid directly), the CCA call is skipped
    ///      and whatever the CCA left us is cached. `tokensFilled` may legitimately be 0 when an
    ///      outsider already claimed.
    function exit(uint64 lastFullyFilledCheckpointBlock, uint64 outbidBlock) external onlyRegistry {
        if (exited) revert AlreadyExited();
        ICCA c = ICCA(cca);

        uint256 currencyBefore = address(currency) == address(0)
            ? address(this).balance
            : currency.balanceOf(address(this));

        ICCA.Bid memory bid = c.bids(bidId);

        // An outsider may have exited (or exited and claimed) at the CCA already. Never call the
        // CCA exit twice: it would revert and permanently lock the claim.
        if (bid.exitedBlock == 0) {
            c.checkpoint();
            // Graduated: exitBid requires maxPrice > clearingPrice strictly; otherwise the partial
            // (outbid) path applies. Not graduated: exitBid performs the full refund.
            if (c.isGraduated()) {
                if (bid.maxPrice > c.clearingPrice()) {
                    c.exitBid(bidId);
                } else {
                    c.exitPartiallyFilledBid(bidId, lastFullyFilledCheckpointBlock, outbidBlock);
                }
            } else {
                c.exitBid(bidId);
            }
        }

        cachedTokensFilled = c.bids(bidId).tokensFilled;
        uint256 currencyAfter = address(currency) == address(0)
            ? address(this).balance
            : currency.balanceOf(address(this));
        cachedRefund = currencyAfter > currencyBefore ? currencyAfter - currencyBefore : 0;
        exited = true;
    }

    /// @notice Settle: claim tokens if the CCA still owes them, then sweep everything to `holder`.
    /// @dev Registry-only. Verification happens here using the cached exit values.
    function finalize(address holder) external onlyRegistry returns (uint256 tokensOut, uint256 currencyOut) {
        if (finalized) revert AlreadyFinalized();
        if (!exited) revert NotExited();

        ICCA c = ICCA(cca);
        if (!_settlementOpen(c)) revert FinalizeTooEarly();

        // claim only when the CCA still holds this bid's fill (an outsider may have claimed already)
        if (cachedTokensFilled > 0 && c.bids(bidId).tokensFilled > 0 && c.isGraduated()) {
            // `claimTokens` requires the end block to be checkpointed (`ensureEndBlockIsCheckpointed`).
            // The CCA exposes no "is checkpointed" view, so call checkpoint() first: it is a no-op
            // once the auction is over (it returns the final checkpoint) and it makes finalize
            // self-sufficient instead of depending on an off-chain agent having done it.
            c.checkpoint();
            c.claimTokens(bidId);
        }

        // sweep the whole balance: token + currency, whoever triggered the CCA calls
        address tokenAddr = c.token();
        tokensOut = IERC20Minimal(tokenAddr).balanceOf(address(this));
        if (tokensOut > 0) {
            SafeERC20Lite.safeTransfer(tokenAddr, holder, tokensOut);
        }

        if (address(currency) == address(0)) {
            currencyOut = address(this).balance;
            if (currencyOut > 0) {
                SafeTransferLib.safeTransferETH(holder, currencyOut);
            }
        } else {
            currencyOut = currency.balanceOf(address(this));
            if (currencyOut > 0) {
                SafeERC20Lite.safeTransfer(address(currency), holder, currencyOut);
            }
        }

        finalized = true;
    }

    /// @dev Claim is open once the claim block is reached (graduated) or the auction has ended
    ///      without graduating.
    function _settlementOpen(ICCA c) internal view returns (bool) {
        if (c.isGraduated()) return block.number >= c.claimBlock();
        return block.number >= c.endBlock();
    }

    /// @dev The pod always routes on the live clearing price (see {exit}); no fallback needed.
}
