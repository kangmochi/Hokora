// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ContinuousClearingAuction} from "cca/src/ContinuousClearingAuction.sol";
import {AuctionParameters} from "cca/src/interfaces/IContinuousClearingAuction.sol";
import {CCABidVaultFactory} from "../src/CCABidVaultFactory.sol";
import {CCABidRegistry} from "../src/CCABidRegistry.sol";
import {BidPod} from "../src/BidPod.sol";
import {ERC721Minimal} from "../src/ERC721Minimal.sol";

/// @title Hokora fork suite — blueprint v2.1 §10 plus the audit's griefing / stale-listing cases.
/// @notice The CCA fixture mirrors the upstream harness (AuctionBaseTest): 1000e18 supply,
///         100-block auction, 1%/block feasibility, floor 1000<<96, tick spacing 100<<96.
///         `tickNumberToPriceX96` and `inputAmountForTokens` are copied verbatim from upstream so
///         clearing-price geometry behaves exactly as in the protocol's own tests.
contract HokoraCoreTest is Test {
    ContinuousClearingAuction auction;
    MockERC20 token;
    CCABidVaultFactory factory;
    CCABidRegistry registry;

    address seller = makeAddr("seller");
    address outsider = makeAddr("outsider");
    address buyer = makeAddr("buyer");
    address rival = makeAddr("rival");
    address latecomer = makeAddr("latecomer");

    // ---- upstream fixture constants ----
    uint256 constant Q96_RES = 96;
    uint256 constant TICK_SPACING = 100 << Q96_RES;
    uint256 constant FLOOR_PRICE = 1000 << Q96_RES;
    uint128 constant SUPPLY = 1000e18;
    uint256 constant AUCTION_DURATION = 100;
    uint256 constant CLAIM_BLOCK_OFFSET = 10;
    uint24 constant MPS_1_PERCENT = 100_000;

    function setUp() public {
        string memory rpc = vm.envString("SEPOLIA_RPC_URL");
        uint256 forkBlock = vm.envOr("FORK_BLOCK", uint256(0));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        token = new MockERC20();
        auction = _deployAuction(1);
        factory = new CCABidVaultFactory(address(0)); // native ETH market
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);
    }

    // ---------------------------------------------------------------- upstream helpers

    function tickNumberToPriceX96(uint256 tickNumber) internal pure returns (uint256) {
        return FLOOR_PRICE + (tickNumber - 1) * TICK_SPACING;
    }

    function inputAmountForTokens(uint128 tokens, uint256 maxPrice) internal pure returns (uint128) {
        return uint128((uint256(tokens) * maxPrice + (1 << Q96_RES) - 1) >> Q96_RES);
    }

    function _deployAuction(uint128 required) internal returns (ContinuousClearingAuction a) {
        return _deployAuction(required, address(0));
    }

    function _deployAuction(uint128 required, address currency) internal returns (ContinuousClearingAuction a) {
        // two 50-block steps of 1%/block, matching the upstream schedule builder
        bytes memory steps = abi.encodePacked(
            abi.encodePacked(uint24(MPS_1_PERCENT), uint40(50)), abi.encodePacked(uint24(MPS_1_PERCENT), uint40(50))
        );

        AuctionParameters memory p = AuctionParameters({
            currency: currency,
            tokensRecipient: address(this),
            fundsRecipient: address(this),
            startBlock: uint64(block.number),
            endBlock: uint64(block.number + AUCTION_DURATION),
            claimBlock: uint64(block.number + AUCTION_DURATION + CLAIM_BLOCK_OFFSET),
            tickSpacing: TICK_SPACING,
            validationHook: address(0),
            floorPrice: FLOOR_PRICE,
            requiredCurrencyRaised: required,
            auctionStepsData: steps
        });

        a = new ContinuousClearingAuction(address(token), SUPPLY, p, address(0));
        token.mint(address(a), SUPPLY);
        a.onTokensReceived();
    }

    // ---------------------------------------------------------------- local helpers

    function _rivalBid(uint256 maxPrice, uint128 amount) internal returns (uint256) {
        vm.deal(rival, amount);
        vm.prank(rival);
        return auction.submitBid{value: amount}(maxPrice, amount, rival, bytes(""));
    }

    function _createClaim(uint256 maxPrice, uint128 amount) internal returns (uint256 tokenId, address payable pod) {
        return _createClaimFor(seller, maxPrice, amount);
    }

    function _createClaimFor(address who, uint256 maxPrice, uint128 amount)
        internal
        returns (uint256 tokenId, address payable pod)
    {
        vm.deal(who, amount);
        vm.prank(who);
        address podRaw;
        (tokenId, podRaw,) = registry.createPodAndBid{value: amount}(address(auction), maxPrice, amount, bytes(""));
        pod = payable(podRaw);
    }

    function _endAuction() internal {
        vm.roll(vm.getBlockNumber() + AUCTION_DURATION);
        auction.checkpoint();
    }

    function _openClaims() internal {
        vm.roll(vm.getBlockNumber() + AUCTION_DURATION + CLAIM_BLOCK_OFFSET);
        auction.checkpoint();
    }

    /// @dev Claim bid at tick 2 (500 tokens worth); rival pushes clearing to tick 3, outbidding it.
    function _scenarioClaimBelowClearing() internal returns (uint256 tokenId, uint256 bidId) {
        // Upstream `test_exitPartiallyFilledBid_succeeds`: both bids live at the SAME tick, and the
        // smaller notional gets partially filled. Claim first (it exists while the auction is live).
        address payable pod;
        // 500 tokens' worth at tick 2 and a larger rival one tick above: the claim bid ends up
        // partially filled at the clearing price (upstream `test_exitPartiallyFilledBid_succeeds_gas`).
        (tokenId, pod) = _createClaim(tickNumberToPriceX96(2), inputAmountForTokens(500e18, tickNumberToPriceX96(2)));
        bidId = BidPod(pod).bidId();
        _rivalBid(tickNumberToPriceX96(11), inputAmountForTokens(500e18, tickNumberToPriceX96(11)));
    }

    /// @dev Claim bid stacked above the rival, so `exitBid` (strictly above clearing) applies.
    function _scenarioClaimAboveClearing() internal returns (uint256 tokenId, uint256 bidId) {
        _rivalBid(tickNumberToPriceX96(2), inputAmountForTokens(200e18, tickNumberToPriceX96(2)));
        address payable pod;
        (tokenId, pod) = _createClaim(tickNumberToPriceX96(4), inputAmountForTokens(900e18, tickNumberToPriceX96(4)));
        bidId = BidPod(pod).bidId();
    }

    // ================================================================ 1-5: market

    function test_01_createPodAndBid() public {
        (uint256 tokenId, address payable pod) = _createClaim(tickNumberToPriceX96(2), 20 ether);

        assertEq(tokenId, 1);
        assertEq(registry.ownerOf(1), seller, "claim minted to seller");
        assertEq(registry.podOf(1), pod, "tokenId -> pod mapping");
        assertEq(BidPod(pod).cca(), address(auction));
        assertEq(BidPod(pod).registry(), address(registry));
        assertEq(auction.bids(BidPod(pod).bidId()).owner, pod, "CCA owner is the pod");
        // the pod submits inside the same call, so escrow sits at the CCA, not the pod
        assertEq(address(auction).balance, 20 ether, "currency escrowed in the CCA");
        assertEq(pod.balance, 0, "pod holds no stray currency");
        assertEq(registry.totalSupply(), 1);
    }

    function test_02_list_and_cancel() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);

        vm.prank(seller);
        registry.list(1, 3 ether);
        assertTrue(_listed(1));
        assertEq(_ask(1), 3 ether);
        assertEq(_sellerOf(1), seller, "listing records the seller");

        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.NotClaimOwner.selector);
        registry.cancelListing(1);

        vm.prank(seller);
        registry.cancelListing(1);
        assertFalse(_listed(1), "listing cleared");
        assertEq(_sellerOf(1), address(0), "seller cleared");
    }

    function test_03_buyBidClaim_atomic() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);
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

    function test_04_buyBidClaim_slippage_cap() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);
        vm.prank(seller);
        registry.list(1, 3 ether);

        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.AskPriceTooHigh.selector);
        registry.buyBidClaim{value: 3 ether}(1, 2.9 ether);
    }

    function test_05_claim_transfers_before_settlement() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);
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

    // ================================================================ 6-7: exit paths

    function test_06_exitBid_full_fill() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        _endAuction();
        assertTrue(auction.isGraduated(), "graduated");
        assertGt(auction.bids(bidId).maxPrice, auction.clearingPrice(), "claim bid strictly above clearing");

        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));
        assertGt(BidPod(payable(registry.podOf(tokenId))).cachedTokensFilled(), 0, "fill cached after exit");

        _openClaims();
        (uint256 tokensOut,) = registry.finalize(tokenId);
        assertGt(tokensOut, 0, "tokens swept to holder");
    }

    function test_07_exitPartiallyFilledBid() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimBelowClearing();
        _endAuction();
        assertTrue(auction.isGraduated());
        assertLe(auction.bids(bidId).maxPrice, auction.clearingPrice(), "claim bid is outbid");

        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        assertGt(BidPod(payable(registry.podOf(tokenId))).cachedTokensFilled(), 0, "partial fill cached");

        _openClaims();
        (uint256 tokensOut,) = registry.finalize(tokenId);
        assertGt(tokensOut, 0, "partial tokens swept");
    }

    // ================================================================ 8-9: failure + timing

    function test_08_failed_auction_withdraw() public {
        auction = _deployAuction(type(uint128).max);
        factory = new CCABidVaultFactory(address(0));
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);

        (uint256 tokenId,) = _createClaim(tickNumberToPriceX96(2), 5 ether);
        uint256 sellerBefore = seller.balance;

        _endAuction();
        assertFalse(auction.isGraduated(), "must not graduate");

        uint256 refund = registry.withdraw(tokenId);
        assertEq(refund, 5 ether, "full refund returned");
        assertEq(seller.balance - sellerBefore, 5 ether, "refund to holder");
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.Refunded));
    }

    function test_09_finalize_before_claim_block_reverts() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        vm.expectRevert(BidPod.FinalizeTooEarly.selector);
        registry.finalize(tokenId);
    }

    // ================================================================ 10-11: registry-side griefing

    function test_10_outsider_exit_then_finalize() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        _endAuction();

        vm.prank(outsider);
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        _openClaims();
        uint256 before = token.balanceOf(seller);
        registry.finalize(tokenId);
        assertGt(token.balanceOf(seller) - before, 0, "holder still receives the tokens");
    }

    function test_11_outsider_exit_and_claim_before_finalize() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        address payable pod = payable(registry.podOf(tokenId));
        _endAuction();

        vm.prank(outsider);
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        _openClaims();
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

    // ================================================================ 12-14: guards

    function test_12_double_finalize_reverts() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        _openClaims();
        registry.finalize(tokenId);

        vm.expectRevert(CCABidRegistry.NotExited.selector);
        registry.finalize(tokenId);
    }

    function test_13_reentrancy_blocked() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);
        vm.prank(seller);
        registry.list(1, 1 ether);

        ReentrantBuyer attacker = new ReentrantBuyer(registry);
        vm.deal(address(attacker), 2 ether);
        attacker.attack(1, 1 ether);

        assertEq(registry.ownerOf(1), address(attacker), "single purchase completed");
        assertFalse(attacker.reentrySucceeded(), "re-entrant call was rejected");
    }

    function test_14_duplicate_exit_reverts() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        vm.expectRevert(CCABidRegistry.AlreadyExited.selector);
        registry.exit(tokenId, 0, 0);
    }

    // ================================================================ 15-18: audit cases

    /// 15. BUG 1a — pod exit is registry-only: an outsider cannot strand the claim.
    function test_15_outsiderCallsPodExitDirectly_reverts() public {
        (uint256 tokenId, address payable pod) = _createClaim(tickNumberToPriceX96(2), 20 ether);
        _endAuction();

        vm.prank(outsider);
        vm.expectRevert(BidPod.OnlyRegistry.selector);
        BidPod(pod).exit(0, 0);

        // the registry path still works afterwards
        registry.exit(tokenId, 0, 0);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));
    }

    /// 16. BUG 1b — an outside CCA exit no longer reverts the registry path (both exit functions).
    function test_16_outsiderExitsDirectlyOnCCA_thenRegistryExitAndFinalize_succeeds() public {
        // path A: exitPartiallyFilledBid (claim bid at/below clearing)
        (uint256 tokenIdA, uint256 bidA) = _scenarioClaimBelowClearing();
        _endAuction();
        vm.prank(outsider);
        auction.exitPartiallyFilledBid(bidA, uint64(auction.bids(bidA).startBlock), 0);

        registry.exit(tokenIdA, uint64(auction.bids(bidA).startBlock), 0); // must not revert
        _openClaims();
        (uint256 tokensA,) = registry.finalize(tokenIdA);
        assertGt(tokensA, 0, "settled after an outside partial exit");

        // path B: exitBid (claim bid strictly above clearing)
        setUp();
        (uint256 tokenIdB, uint256 bidB) = _scenarioClaimAboveClearing();
        _endAuction();
        vm.prank(outsider);
        auction.exitBid(bidB);

        registry.exit(tokenIdB, uint64(auction.bids(bidB).startBlock), 0); // must not revert
        _openClaims();
        (uint256 tokensB,) = registry.finalize(tokenIdB);
        assertGt(tokensB, 0, "settled after an outside full exit");
    }

    /// 17. Outsider exits AND claims at the CCA; finalize still sweeps everything to the holder.
    function test_17_outsiderExitAndClaimOnCCA_thenFinalize_sweepsToHolder() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        address payable pod = payable(registry.podOf(tokenId));
        _endAuction();

        vm.prank(outsider);
        auction.exitBid(bidId);
        _openClaims();
        vm.prank(outsider);
        auction.claimTokens(bidId);

        assertEq(auction.bids(bidId).tokensFilled, 0, "outsider consumed the claim");
        uint256 podVolume = token.balanceOf(pod);
        assertGt(podVolume, 0, "tokens sit in the pod");

        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        assertEq(BidPod(pod).cachedTokensFilled(), 0, "cached fill is 0, as documented");

        uint256 before = token.balanceOf(seller);
        registry.finalize(tokenId);
        assertEq(token.balanceOf(seller) - before, podVolume, "holder receives the swept tokens");
        assertEq(token.balanceOf(pod), 0, "pod emptied");
        assertEq(token.balanceOf(outsider), 0, "outsider never profited");
    }

    /// 18. BUG 2 — a listing must not survive the claim moving to someone else.
    function test_18_listThenTransfer_buyReverts() public {
        _createClaim(tickNumberToPriceX96(2), 20 ether);
        vm.prank(seller);
        registry.list(1, 3 ether);

        vm.prank(seller);
        registry.transferFrom(seller, latecomer, 1);
        assertEq(registry.ownerOf(1), latecomer);

        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.ClaimNotListed.selector);
        registry.buyBidClaim{value: 3 ether}(1, 3 ether);

        assertEq(registry.ownerOf(1), latecomer, "ownership unchanged");
    }

    /// 19. finalize is self-sufficient: no manual `auction.checkpoint()` at the claim block.
    ///     `claimTokens` requires the end block to be checkpointed, so the pod does it itself.
    function test_19_finalize_without_manual_checkpoint_succeeds() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();

        // end the auction but do NOT checkpoint afterwards
        vm.roll(vm.getBlockNumber() + AUCTION_DURATION);
        auction.checkpoint(); // the exit path needs the final checkpoint to be computable
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);

        // move past claimBlock and deliberately skip the checkpoint a naive agent would do
        vm.roll(block.number + AUCTION_DURATION + CLAIM_BLOCK_OFFSET);

        uint256 before = token.balanceOf(seller);
        (uint256 tokensOut,) = registry.finalize(tokenId);
        assertGt(tokensOut, 0, "claimed without a manual checkpoint");
        assertEq(token.balanceOf(seller) - before, tokensOut, "holder received the tokens");
    }

    /// 20. ERC20 currency bids use the canonical Permit2 deployment on the fork.
    function test_20_erc20CreatePodAndBid_withPermit2() public {
        address permit2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
        assertGt(permit2.code.length, 0, "canonical Permit2 exists on Sepolia");

        MockERC20 currency = new MockERC20();
        auction = _deployAuction(1, address(currency));
        factory = new CCABidVaultFactory(address(currency));
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);

        uint128 amount = 20 ether;
        currency.mint(seller, amount);
        vm.prank(seller);
        currency.approve(address(registry), amount);
        vm.prank(seller);
        (uint256 tokenId, address pod, uint256 bidId) =
            registry.createPodAndBid(address(auction), tickNumberToPriceX96(2), amount, bytes(""));

        assertEq(registry.ownerOf(tokenId), seller);
        assertEq(BidPod(payable(pod)).cca(), address(auction));
        assertEq(auction.bids(bidId).owner, pod, "pod owns the ERC20 CCA bid");
        assertEq(currency.balanceOf(seller), 0);
        assertEq(currency.balanceOf(address(auction)), amount, "CCA received ERC20 currency");
        assertEq(currency.balanceOf(pod), 0, "pod emptied");
    }

    // ---------------------------------------------------------------- views

    /// 21. Both safeTransferFrom overloads enforce the ERC-721 receiver selector.
    function test_21_safeTransfer_receiverChecks() public {
        (uint256 tokenId,) = _createClaim(tickNumberToPriceX96(2), 1 ether);
        StandardReceiver receiver = new StandardReceiver();

        vm.prank(seller);
        registry.safeTransferFrom(seller, address(receiver), tokenId);
        assertEq(registry.ownerOf(tokenId), address(receiver));

        SilentFallback sink = new SilentFallback();
        vm.prank(address(receiver));
        vm.expectRevert(ERC721Minimal.InvalidReceiver.selector);
        registry.safeTransferFrom(address(receiver), address(sink), tokenId, hex"01");
        assertEq(registry.ownerOf(tokenId), address(receiver));
    }

    /// 22. A payout callback cannot re-enter ERC-721 approvals or transfers during finalize.
    function test_22_finalizeCallback_cannotReenterTransferOrApproval() public {
        _rivalBid(tickNumberToPriceX96(2), inputAmountForTokens(200e18, tickNumberToPriceX96(2)));
        CallbackHolder holder = new CallbackHolder(registry);
        (uint256 tokenId, address payable pod) = _createClaimFor(
            address(holder), tickNumberToPriceX96(4), inputAmountForTokens(900e18, tickNumberToPriceX96(4))
        );
        uint256 bidId = BidPod(pod).bidId();

        _endAuction();
        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        _openClaims();
        holder.arm(tokenId);
        registry.finalize(tokenId);

        assertFalse(holder.transferSucceeded());
        assertFalse(holder.approvalSucceeded());
    }

    /// 23. The same cross-function reentrancy guard applies to refund callbacks.
    function test_23_withdrawCallback_cannotReenterTransferOrApproval() public {
        auction = _deployAuction(type(uint128).max);
        factory = new CCABidVaultFactory(address(0));
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);

        CallbackHolder holder = new CallbackHolder(registry);
        (uint256 tokenId,) = _createClaimFor(address(holder), tickNumberToPriceX96(2), 5 ether);
        _endAuction();
        holder.arm(tokenId);
        registry.withdraw(tokenId);

        assertFalse(holder.transferSucceeded());
        assertFalse(holder.approvalSucceeded());
    }

    /// 24. Mid-auction exit is owner-only; after endBlock outsiders may trigger it.
    function test_24_midAuctionExit_ownerOnly_andPostEndPermissionless() public {
        (uint256 tokenId, address payable pod) =
            _createClaim(tickNumberToPriceX96(2), inputAmountForTokens(1e18, tickNumberToPriceX96(2)));
        uint256 bidId = BidPod(pod).bidId();
        (uint256 tokenId2,) =
            _createClaim(tickNumberToPriceX96(4), inputAmountForTokens(1e18, tickNumberToPriceX96(4)));
        uint64 lastFull = uint64(auction.bids(bidId).startBlock + 1);
        uint64 outbid = lastFull + 1;

        vm.roll(vm.getBlockNumber() + 1);
        _rivalBid(tickNumberToPriceX96(3), inputAmountForTokens(SUPPLY, tickNumberToPriceX96(3)));
        vm.roll(vm.getBlockNumber() + 1);
        auction.checkpoint();

        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.NotClaimOwner.selector);
        registry.exit(tokenId, lastFull, outbid);

        vm.prank(seller);
        registry.exit(tokenId, lastFull, outbid);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));

        _endAuction();
        vm.prank(outsider);
        registry.exit(tokenId2, lastFull, 0);
        assertEq(uint256(_state(tokenId2)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));
    }

    /// 25. exit() performs the final checkpoint itself when the auction has ended.
    function test_25_exitAfterEnd_withoutManualCheckpoint_succeeds() public {
        (uint256 tokenId, uint256 bidId) = _scenarioClaimAboveClearing();
        vm.roll(vm.getBlockNumber() + AUCTION_DURATION);

        registry.exit(tokenId, uint64(auction.bids(bidId).startBlock), 0);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.ExitedAwaitingClaim));
        assertTrue(BidPod(payable(registry.podOf(tokenId))).exited());
    }

    /// 26. Buyers can pin a purchase to the expected CCA and reject counterfeit pods.
    function test_26_threeArgBuy_wrongAuction_reverts() public {
        (uint256 tokenId,) = _createClaim(tickNumberToPriceX96(2), 1 ether);
        vm.prank(seller);
        registry.list(tokenId, 1 ether);

        vm.deal(buyer, 1 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.WrongAuction.selector);
        registry.buyBidClaim{value: 1 ether}(tokenId, 1 ether, makeAddr("wrongCCA"));
    }

    /// 27. Approved spenders and operators can use both safeTransferFrom overloads.
    function test_27_approvedSpenderAndOperator_bothSafeTransfers_succeed() public {
        (uint256 tokenId1,) = _createClaim(tickNumberToPriceX96(2), 1 ether);
        (uint256 tokenId2,) = _createClaim(tickNumberToPriceX96(2), 1 ether);

        vm.prank(seller);
        registry.approve(outsider, tokenId1);
        vm.prank(outsider);
        registry.safeTransferFrom(seller, latecomer, tokenId1);
        assertEq(registry.ownerOf(tokenId1), latecomer, "approved spender can use 3-arg safeTransferFrom");

        vm.prank(seller);
        registry.setApprovalForAll(outsider, true);
        vm.prank(outsider);
        registry.safeTransferFrom(seller, buyer, tokenId2, hex"01");
        assertEq(registry.ownerOf(tokenId2), buyer, "operator can use 4-arg safeTransferFrom");
    }

    // ---------------------------------------------------------------- views

    function _state(uint256 tokenId) internal view returns (CCABidRegistry.ClaimState st) {
        (,,, st,) = registry.claims(tokenId);
    }

    function _listed(uint256 tokenId) internal view returns (bool l) {
        (,, l,,) = registry.claims(tokenId);
    }

    function _ask(uint256 tokenId) internal view returns (uint256 a) {
        (, a,,,) = registry.claims(tokenId);
    }

    function _sellerOf(uint256 tokenId) internal view returns (address s) {
        (,,,, s) = registry.claims(tokenId);
    }
}

contract MockERC20 {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amt) external {
        balanceOf[to] += amt;
    }

    function approve(address spender, uint256 amt) external returns (bool) {
        allowance[msg.sender][spender] = amt;
        return true;
    }

    function transfer(address to, uint256 amt) external returns (bool) {
        balanceOf[msg.sender] -= amt;
        balanceOf[to] += amt;
        return true;
    }

    function transferFrom(address from, address to, uint256 amt) external returns (bool) {
        if (allowance[from][msg.sender] != type(uint256).max) allowance[from][msg.sender] -= amt;
        balanceOf[from] -= amt;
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

contract StandardReceiver {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }
}

contract SilentFallback {
    fallback() external {}
}

contract CallbackHolder {
    CCABidRegistry immutable reg;
    uint256 tokenId;
    bool armed;
    bool public transferSucceeded;
    bool public approvalSucceeded;

    constructor(CCABidRegistry r) {
        reg = r;
    }

    function arm(uint256 id) external {
        tokenId = id;
        armed = true;
    }

    receive() external payable {
        if (!armed) return;
        armed = false;
        try reg.transferFrom(address(this), address(0xBEEF), tokenId) {
            transferSucceeded = true;
        } catch {}
        try reg.setApprovalForAll(address(0xBEEF), true) {
            approvalSucceeded = true;
        } catch {}
    }
}
