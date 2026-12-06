// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC721Minimal} from "./ERC721Minimal.sol";
import {ICCA} from "./interfaces/ICCA.sol";
import {BidPod} from "./BidPod.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {SafeERC20Lite} from "./SafeERC20Lite.sol";

/// @title CCABidRegistry
/// @notice Single ERC-721 collection + marketplace entrypoint for claims on locked CCA bids.
///
/// State machine (blueprint v2.1 §3.2):
///   Active --exit()--> ExitedAwaitingClaim --finalize()--> Settled
///   Active --withdraw()--> Refunded          (auction ended without graduating)
///
/// @dev Invariants:
///      - The NFT is burned only inside `finalize` / `withdraw`, never at `exit`.
///      - `exit` performs only the CCA exit and caches `tokensFilled` for verification.
///      - Settlement sweeps to `ownerOf(tokenId)` at execution time: the latest holder always wins.
///      - State-changing functions follow checks-effects-interactions; external calls (NFT
///        transfer hook, pod sweep) happen after state is written.
contract CCABidRegistry is ERC721Minimal {
    enum ClaimState {
        None,
        Active,
        ExitedAwaitingClaim,
        Settled,
        Refunded
    }

    struct Claim {
        address pod;
        uint256 askPrice;
        bool listed;
        ClaimState state;
        address seller; // who listed; a stale listing must not sell someone else's claim
    }

    error BidNotOpen();
    error WrongCurrency();
    error NotClaimOwner();
    error ClaimNotActive();
    error ClaimNotListed();
    error ClaimAlreadyListed();
    error AskPriceTooHigh();
    error IncorrectPayment();
    error SelfPurchase();
    error ListingSuperseded();
    error NotExited();
    error AlreadyExited();
    error NothingToDo();
    error AuctionGraduated();
    error SettlementTooEarly();
    error CloneFailed();
    error OnlyOwner();
    error InvalidAuction();
    error AuctionNotAllowed();
    error WrongAuction();

    event PodAndBidCreated(uint256 indexed tokenId, address indexed pod, address indexed cca, uint256 bidId);
    event ClaimListed(uint256 indexed tokenId, address indexed seller, uint256 askPrice);
    event ClaimListingCancelled(uint256 indexed tokenId);
    event ClaimPurchased(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price);
    event ClaimExited(uint256 indexed tokenId, uint256 tokensFilled);
    event ClaimSettled(uint256 indexed tokenId, address indexed holder, uint256 tokensOut, uint256 currencyOut);
    event ClaimRefunded(uint256 indexed tokenId, address indexed holder, uint256 currencyOut);
    event AuctionAllowedUpdated(address indexed auction, bool allowed);

    /// @notice Currency bids are denominated in (address(0) = native ETH).
    address public immutable CURRENCY;
    /// @notice EIP-1167 implementation every pod clone delegates to.
    address public immutable POD_IMPL;
    /// @notice Hokora factory allowed to manage the auction allowlist.
    address public immutable OWNER;

    uint256 public nextTokenId = 1;

    mapping(uint256 => Claim) public claims;
    mapping(address => bool) public allowedAuction;

    modifier onlyOwner() {
        if (msg.sender != OWNER) revert OnlyOwner();
        _;
    }

    constructor(address currency_, address podImpl_) ERC721Minimal("Hokora Bid Claims", "HOKORA") {
        CURRENCY = currency_;
        POD_IMPL = podImpl_;
        OWNER = msg.sender;
    }

    /// @notice Allow or revoke an auction. Only the deploying Hokora factory can call this.
    function setAuctionAllowed(address auction, bool allowed) external onlyOwner {
        if (auction == address(0)) revert InvalidAuction();
        allowedAuction[auction] = allowed;
        emit AuctionAllowedUpdated(auction, allowed);
    }

    // ------------------------------------------------------------------ create

    /// @notice Clone a pod, submit the bid with the pod as CCA owner, mint the claim to the seller.
    /// @dev Native currency: `msg.value == amount`. ERC20: registry needs `amount` allowance.
    function createPodAndBid(address cca, uint256 maxPriceQ96, uint128 amount, bytes calldata hookData)
        external
        payable
        nonReentrant
        returns (uint256 tokenId, address pod, uint256 bidId)
    {
        if (amount == 0) revert IncorrectPayment();
        if (cca.code.length == 0) revert InvalidAuction();
        if (!allowedAuction[cca]) revert AuctionNotAllowed();
        if (CURRENCY == address(0)) {
            if (msg.value != amount) revert IncorrectPayment();
        } else if (msg.value != 0) {
            revert WrongCurrency();
        }
        if (ICCA(cca).currency() != CURRENCY) revert WrongCurrency();
        if (block.number >= ICCA(cca).endBlock()) revert BidNotOpen();

        tokenId = nextTokenId++;
        pod = _clone(POD_IMPL);
        if (pod == address(0)) revert CloneFailed();

        BidPod(payable(pod)).initialize(address(this), cca, CURRENCY, tokenId, 0);

        if (CURRENCY == address(0)) {
            BidPod(payable(pod)).depositNative{value: amount}();
        } else {
            SafeERC20Lite.safeTransferFrom(CURRENCY, msg.sender, pod, amount);
        }

        bidId = BidPod(payable(pod)).submitWrappedBid(maxPriceQ96, amount, hookData);

        claims[tokenId] =
            Claim({pod: pod, askPrice: 0, listed: false, state: ClaimState.Active, seller: address(0)});
        _mint(msg.sender, tokenId);

        emit PodAndBidCreated(tokenId, pod, cca, bidId);
    }

    // ------------------------------------------------------------------ marketplace

    function list(uint256 tokenId, uint256 askPrice) external nonReentrant {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.Active) revert ClaimNotActive();
        if (ownerOf(tokenId) != msg.sender) revert NotClaimOwner();
        if (c.listed) revert ClaimAlreadyListed();

        c.listed = true;
        c.askPrice = askPrice;
        c.seller = msg.sender;
        emit ClaimListed(tokenId, msg.sender, askPrice);
    }

    function cancelListing(uint256 tokenId) external nonReentrant {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.Active) revert ClaimNotActive();
        if (ownerOf(tokenId) != msg.sender) revert NotClaimOwner();
        if (!c.listed) revert ClaimNotListed();

        c.listed = false;
        c.askPrice = 0;
        c.seller = address(0);
        emit ClaimListingCancelled(tokenId);
    }

    /// @notice Atomic purchase: check slippage, move currency to the seller, move the NFT.
    function buyBidClaim(uint256 tokenId, uint256 maxAskPrice) external payable nonReentrant {
        _buyBidClaim(tokenId, maxAskPrice);
    }

    /// @notice Same purchase, pinned to the auction the buyer expects.
    function buyBidClaim(uint256 tokenId, uint256 maxAskPrice, address expectedCca)
        external
        payable
        nonReentrant
    {
        if (BidPod(payable(claims[tokenId].pod)).cca() != expectedCca) revert WrongAuction();
        _buyBidClaim(tokenId, maxAskPrice);
    }

    function _buyBidClaim(uint256 tokenId, uint256 maxAskPrice) internal {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.Active) revert ClaimNotActive();
        if (!c.listed) revert ClaimNotListed();

        uint256 price = c.askPrice;
        if (price > maxAskPrice) revert AskPriceTooHigh();

        address seller = c.seller;
        // stale listing guard: if the claim moved since it was listed, the listing is void
        if (seller == address(0) || ownerOf(tokenId) != seller) revert ListingSuperseded();
        if (seller == msg.sender) revert SelfPurchase();

        if (CURRENCY == address(0)) {
            if (msg.value != price) revert IncorrectPayment();
        } else {
            if (msg.value != 0) revert WrongCurrency();
            SafeERC20Lite.safeTransferFrom(CURRENCY, msg.sender, seller, price);
        }

        // effects before the NFT transfer (which may call the receiver hook)
        c.listed = false;
        c.askPrice = 0;
        c.seller = address(0);
        _transfer(seller, msg.sender, tokenId);

        if (CURRENCY == address(0)) {
            SafeTransferLib.safeTransferETH(seller, price);
        }

        emit ClaimPurchased(tokenId, seller, msg.sender, price);
    }

    // ------------------------------------------------------------------ settlement

    /// @notice Perform the CCA exit. Permissionless: the payout is bound to the pod, not the caller.
    function exit(uint256 tokenId, uint64 lastFullyFilledCheckpointBlock, uint64 outbidBlock) external nonReentrant {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.Active) revert AlreadyExited();
        if (block.number < ICCA(BidPod(payable(c.pod)).cca()).endBlock() && msg.sender != ownerOf(tokenId)) {
            revert NotClaimOwner();
        }

        c.state = ClaimState.ExitedAwaitingClaim;
        c.listed = false;
        c.askPrice = 0;
        c.seller = address(0);

        BidPod(payable(c.pod)).exit(lastFullyFilledCheckpointBlock, outbidBlock);
        emit ClaimExited(tokenId, BidPod(payable(c.pod)).cachedTokensFilled());
    }

    /// @notice Burn the NFT, then sweep token + currency to the holder captured before the burn.
    /// @dev The NFT is burned before the pod payout so it cannot be sold from a payout callback.
    /// @dev Reverts until the CCA permits claim (claimBlock after graduation, endBlock otherwise).
    function finalize(uint256 tokenId) external nonReentrant returns (uint256 tokensOut, uint256 currencyOut) {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.ExitedAwaitingClaim) revert NotExited();

        address holder = ownerOf(tokenId);
        c.state = ClaimState.Settled;
        _burn(tokenId);

        (tokensOut, currencyOut) = BidPod(payable(c.pod)).finalize(holder);

        emit ClaimSettled(tokenId, holder, tokensOut, currencyOut);
    }

    /// @notice Refund path for an auction that never graduated, after it has ended.
    function withdraw(uint256 tokenId) external nonReentrant returns (uint256 currencyOut) {
        Claim storage c = claims[tokenId];
        if (c.state != ClaimState.Active) revert AlreadyExited();

        address cca = BidPod(payable(c.pod)).cca();
        if (block.number < ICCA(cca).endBlock()) revert SettlementTooEarly();
        ICCA(cca).checkpoint();
        if (ICCA(cca).isGraduated()) revert AuctionGraduated();

        address holder = ownerOf(tokenId);
        c.state = ClaimState.Refunded;
        c.listed = false;
        c.askPrice = 0;
        c.seller = address(0);

        _burn(tokenId);
        BidPod(payable(c.pod)).exit(0, 0);
        (, currencyOut) = BidPod(payable(c.pod)).finalize(holder);

        emit ClaimRefunded(tokenId, holder, currencyOut);
    }

    // ------------------------------------------------------------------ views

    function podOf(uint256 tokenId) external view returns (address) {
        return claims[tokenId].pod;
    }

    // ------------------------------------------------------------------ internals

    function _clone(address implementation) internal returns (address instance) {
        // EIP-1167 minimal proxy: 0x363d3d373d3d3d363d73<impl>5af43d82803e903d91602b57fd5bf3
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, 0x3d602d80600a3d3981f3363d3d373d3d3d363d73000000000000000000000000)
            mstore(add(ptr, 0x14), shl(0x60, implementation))
            mstore(add(ptr, 0x28), 0x5af43d82803e903d91602b57fd5bf30000000000000000000000000000000000)
            instance := create(0, ptr, 0x37)
        }
    }

    function _beforeTokenTransfer(address from, address to, uint256 tokenId) internal override {
        Claim storage c = claims[tokenId];
        if (c.listed) emit ClaimListingCancelled(tokenId);
        c.listed = false;
        c.askPrice = 0;
        c.seller = address(0);
        super._beforeTokenTransfer(from, to, tokenId);
    }
}
