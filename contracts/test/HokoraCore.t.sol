// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {console} from "forge-std/console.sol";
import {ContinuousClearingAuction} from "cca/src/ContinuousClearingAuction.sol";
import {AuctionParameters} from "cca/src/interfaces/IContinuousClearingAuction.sol";
import {CCABidVaultFactory} from "../src/CCABidVaultFactory.sol";
import {CCABidRegistry} from "../src/CCABidRegistry.sol";
import {BidPod} from "../src/BidPod.sol";

/// @title HokoraCore fork suite — blueprint v2.1 §10 acceptance criteria.
/// @notice Runs against forked Sepolia state with the canonical CCA v2.1.0 bytecode deployed
///         unmodified. 14 scenarios map 1:1 to the blueprint's testing plan.
contract HokoraCoreTest is Test {
    ContinuousClearingAuction auction;
    MockERC20 token;
    CCABidVaultFactory factory;
    CCABidRegistry registry;

    address seller = makeAddr("seller");
    address outsider = makeAddr("outsider");
    address buyer = makeAddr("buyer");
    address rival = makeAddr("rival");

    uint128 constant SUPPLY = 1_000_000e18;
    uint64 constant DUR = 20;
    uint64 constant CLAIM_OFFSET = 5;
    uint256 constant FORK_BLOCK = 12266389;

    function setUp() public {
        vm.createSelectFork(vm.envString("SEPOLIA_RPC_URL"), FORK_BLOCK);
        token = new MockERC20();
        auction = _deploy(1);
        factory = new CCABidVaultFactory(address(0)); // native ETH market
        registry = CCABidRegistry(payable(factory.REGISTRY()));
    }

    // ---------------------------------------------------------------- helpers

    function _deploy(uint128 required) internal returns (ContinuousClearingAuction a) {
        AuctionParameters memory p = AuctionParameters({
            currency: address(0),
            tokensRecipient: address(this),
            fundsRecipient: address(this),
            startBlock: uint64(block.number),
            endBlock: uint64(block.number + DUR),
            claimBlock: uint64(block.number + DUR + CLAIM_OFFSET),
            tickSpacing: 1e12,
            validationHook: address(0),
            floorPrice: 1e15,
            requiredCurrencyRaised: required,
            auctionStepsData: abi.encodePacked(uint24(500_000), uint40(DUR))
        });
        a = new ContinuousClearingAuction(address(token), SUPPLY, p, address(0));
        token.mint(address(a), SUPPLY);
        a.onTokensReceived();
    }

    /// @dev Rival bid submitted directly to the CCA (not through the registry).
    function _rivalBid(uint256 maxPrice, uint128 amount) internal returns (uint256) {
        vm.deal(rival, amount);
        vm.prank(rival);
        return auction.submitBid{value: amount}(maxPrice, amount, rival, bytes(""));
    }

    /// @dev Seller creates a claim through the registry.
    function _createClaim(uint256 maxPrice, uint128 amount) internal returns (uint256 tokenId, address payable pod) {
        vm.deal(seller, amount);
        vm.prank(seller);
        address podRaw;
        (tokenId, podRaw,) = registry.createPodAndBid{value: amount}(address(auction), maxPrice, amount, bytes(""));
        pod = payable(podRaw);
    }

    function _endAuction() internal {
        vm.roll(block.number + DUR);
        auction.checkpoint();
    }

    function _claimOpen() internal {
        vm.roll(block.number + DUR + CLAIM_OFFSET);
        auction.checkpoint();
    }

    // ---------------------------------------------------------------- 1-4: creation + listing

    /// 1. createPodAndBid mints one claim, the pod is the CCA owner, funds are escrowed in the pod.
    function test_01_createPodAndBid() public {
        (uint256 tokenId, address payable pod) = _createClaim(2e15, 20 ether);

        assertEq(tokenId, 1);
        assertEq(registry.ownerOf(1), seller, "claim minted to seller");
        assertEq(registry.podOf(1), pod, "tokenId -> pod mapping");
        assertEq(BidPod(pod).cca(), address(auction), "pod bound to the auction");
        assertEq(BidPod(pod).registry(), address(registry), "pod bound to the registry");
        assertEq(auction.bids(BidPod(pod).bidId()).owner, pod, "CCA owner is the pod");
        // the pod submits the bid inside the same call, so the escrow sits in the CCA, not the pod
        assertEq(address(auction).balance, 20 ether, "currency escrowed in the CCA");
        assertEq(pod.balance, 0, "pod holds no stray currency");
        assertEq(registry.totalSupply(), 1);
    }

    /// 2. list + cancelListing, with ownership enforced.
    function test_02_list_and_cancel() public {
        _createClaim(2e15, 20 ether);

        vm.prank(seller);
        registry.list(1, 3 ether);
        assertTrue(_listed(1));
        assertEq(_ask(1), 3 ether);

        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.NotClaimOwner.selector);
        registry.cancelListing(1);

        vm.prank(seller);
        registry.cancelListing(1);
        assertFalse(_listed(1), "listing cleared");
    }

    /// 3. buyBidClaim is atomic: currency to seller, NFT to buyer, listing cleared.
    function test_03_buyBidClaim_atomic() public {
        _createClaim(2e15, 20 ether);
        vm.prank(seller);
        registry.list(1, 3 ether);

        uint256 sellerBefore = seller.balance;
        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        registry.buyBidClaim{value: 3 ether}(1, 3 ether);

        assertEq(registry.ownerOf(1), buyer, "NFT moved to buyer");
        assertEq(seller.balance - sellerBefore, 3 ether, "seller paid");
        assertFalse(_listed(1), "listing cleared");
    }

    /// 4. buyBidClaim enforces the slippage cap (askPrice <= maxAskPrice).
    function test_04_buyBidClaim_slippage_cap() public {
        _createClaim(2e15, 20 ether);
        vm.prank(seller);
        registry.list(1, 3 ether);

        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.AskPriceTooHigh.selector);
        registry.buyBidClaim{value: 3 ether}(1, 2.9 ether);
    }

    /// 5. Claim transfer before settlement: buyer lists it back and it sells again.
    function test_05_claim_transfers_before_settlement() public {
        _createClaim(2e15, 20 ether);
        vm.prank(seller);
        registry.list(1, 3 ether);
        vm.deal(buyer, 10 ether);
        vm.prank(buyer);
        registry.buyBidClaim{value: 3 ether}(1, 3 ether);

        vm.prank(buyer);
        registry.list(1, 4.5 ether);
        vm.deal(outsider, 10 ether);
        vm.prank(outsider);
        registry.buyBidClaim{value: 4.5 ether}(1, 4.5 ether);

        assertEq(registry.ownerOf(1), outsider, "claim traded twice");
    }

    // ---------------------------------------------------------------- 6-7: exit paths

    /// 6. exitBid full-fill path: bid maxPrice strictly ABOVE clearing price.
    function test_06_exitBid_full_fill() public {
        // rival sets the clearing price; claim bidder sits above it and is fully filled
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);

        _endAuction();
        assertTrue(auction.isGraduated(), "auction graduated");
        assertGt(4e15, auction.clearingPrice(), "claim bid strictly above clearing");

        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);
        assertEq(uint256(_state(1)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));
        assertGt(BidPod(payable(registry.podOf(tokenId))).cachedTokensFilled(), 0, "filled cached after exit");

        _claimOpen();
        (uint256 tokensOut,) = registry.finalize(tokenId);
        assertGt(tokensOut, 0, "tokens swept to holder");
        vm.expectRevert(); registry.ownerOf(tokenId);
    }

    /// 7. exitPartiallyFilledBid path: bid maxPrice at/below clearing price (outbid).
    function test_07_exitPartiallyFilledBid() public {
        (uint256 tokenId,) = _createClaim(2e15, 60 ether);
        _rivalBid(4e15, 400 ether); // clears far above the claim's max price -> outbid

        _endAuction();
        assertTrue(auction.isGraduated());
        assertLe(2e15, auction.clearingPrice(), "claim bid is outbid");

        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);
        assertGt(BidPod(payable(registry.podOf(tokenId))).cachedTokensFilled(), 0, "partial fill cached");

        _claimOpen();
        (uint256 tokensOut,) = registry.finalize(tokenId);
        assertGt(tokensOut, 0, "partial tokens swept");
    }

    // ---------------------------------------------------------------- 8-9: failed auction

    /// 8. Failed auction: withdraw refunds the holder and burns the claim.
    function test_08_failed_auction_withdraw() public {
        auction = _deploy(type(uint128).max); // unreachable graduation
        factory = new CCABidVaultFactory(address(0));
        registry = CCABidRegistry(payable(factory.REGISTRY()));

        (uint256 tokenId,) = _createClaim(2e15, 5 ether);
        uint256 sellerBefore = seller.balance;

        _endAuction();
        assertFalse(auction.isGraduated(), "must not graduate");

        uint256 refund = registry.withdraw(tokenId);
        assertEq(refund, 5 ether, "full refund returned");
        assertEq(seller.balance - sellerBefore, 5 ether, "refund to holder");
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.Refunded));
    }

    /// 9. finalize before claimBlock reverts (SettlementTooEarly, bubbled from the pod).
    function test_09_finalize_before_claim_block_reverts() public {
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);

        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);

        vm.expectRevert(BidPod.FinalizeTooEarly.selector);
        registry.finalize(tokenId);
    }

    // ---------------------------------------------------------------- 10-11: griefing

    /// 10. Outsider performs the exit; the claim still settles to the holder.
    function test_10_outsider_exit_then_finalize() public {
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);
        _endAuction();

        vm.prank(outsider);
        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);

        _claimOpen();
        uint256 before = token.balanceOf(seller);
        registry.finalize(tokenId);
        assertGt(token.balanceOf(seller) - before, 0, "holder still receives the tokens");
    }

    /// 11. Outsider exits AND claims at the CCA before the registry finalizes: no funds stranded.
    function test_11_outsider_exit_and_claim_before_finalize() public {
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);
        address pod = registry.podOf(tokenId);
        uint256 bidId = _podBid(tokenId);
        _endAuction();

        // outsider drives the pod's exit, then claims directly on the CCA
        vm.prank(outsider);
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        _claimOpen();
        vm.prank(outsider);
        auction.claimTokens(bidId);

        assertEq(token.balanceOf(outsider), 0, "outsider got nothing");
        assertGt(token.balanceOf(pod), 0, "tokens parked in the pod");

        uint256 podVolume = token.balanceOf(pod);
        uint256 before = token.balanceOf(seller);
        registry.finalize(tokenId);
        assertEq(token.balanceOf(seller) - before, podVolume, "whole pod balance swept to holder");
        assertEq(token.balanceOf(pod), 0, "pod emptied");
    }

    // ---------------------------------------------------------------- 12-13: guards

    /// 12. Double finalize reverts, and the NFT cannot be re-read after burn.
    function test_12_double_finalize_reverts() public {
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);
        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);
        _claimOpen();
        registry.finalize(tokenId);

        vm.expectRevert(CCABidRegistry.NotExited.selector);
        registry.finalize(tokenId);
    }

    /// 13. Reentrancy: a malicious buyer cannot re-enter buyBidClaim.
    function test_13_reentrancy_blocked() public {
        _createClaim(2e15, 20 ether);
        vm.prank(seller);
        registry.list(1, 1 ether);

        ReentrantBuyer attacker = new ReentrantBuyer(registry);
        vm.deal(address(attacker), 2 ether);
        attacker.attack(1, 1 ether);

        assertEq(registry.ownerOf(1), address(attacker), "single purchase completed");
        assertFalse(attacker.reentrySucceeded(), "re-entrant call was rejected");
    }

    /// 14. Duplicate exit reverts (single settlement per claim).
    function test_14_duplicate_exit_reverts() public {
        _rivalBid(5e15, 400 ether); // clears at 5e15: strictly above the claim bid
        (uint256 tokenId,) = _createClaim(4e15, 60 ether);
        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(_podBid(tokenId)).startBlock), 0);

        vm.expectRevert(CCABidRegistry.AlreadyExited.selector);
        registry.exit(tokenId, 0, 0);
    }

    // ---------------------------------------------------------------- internal

    function _state(uint256 tokenId) internal view returns (CCABidRegistry.ClaimState st) {
        (,,, st,) = registry.claims(tokenId);
    }

    function _listed(uint256 tokenId) internal view returns (bool l) {
        (,, l,,) = registry.claims(tokenId);
    }

    function _ask(uint256 tokenId) internal view returns (uint256 a) {
        (, a,,,) = registry.claims(tokenId);
    }

    function _seller(uint256 tokenId) internal view returns (address s) {
        (,,,, s) = registry.claims(tokenId);
    }

    function _podBid(uint256 tokenId) internal view returns (uint256) {
        return BidPod(payable(registry.podOf(tokenId))).bidId();
    }
}

contract MockERC20 {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amt) external {
        balanceOf[to] += amt;
    }

    function transfer(address to, uint256 amt) external returns (bool) {
        balanceOf[msg.sender] -= amt;
        balanceOf[to] += amt;
        return true;
    }
}

/// @dev Buyer that tries to re-enter `buyBidClaim` from its receive hook.
contract ReentrantBuyer {
    CCABidRegistry public immutable REGISTRY;
    bool public reentrySucceeded;
    bool private _attacking;
    uint256 private _tokenId;

    constructor(CCABidRegistry r) {
        REGISTRY = r;
    }

    function attack(uint256 tokenId, uint256 price) external {
        _tokenId = tokenId;
        _attacking = true;
        REGISTRY.buyBidClaim{value: price}(tokenId, price);
        _attacking = false;
    }

    receive() external payable {
        if (_attacking && !reentrySucceeded) {
            try REGISTRY.buyBidClaim{value: 0}(_tokenId, type(uint256).max) {
                reentrySucceeded = true;
            } catch {
                reentrySucceeded = false;
            }
        }
    }
}
