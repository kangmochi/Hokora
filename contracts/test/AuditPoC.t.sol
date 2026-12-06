// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {DeployPermit2} from "permit2/test/utils/DeployPermit2.sol";
import {CCABidVaultFactory} from "../src/CCABidVaultFactory.sol";
import {CCABidRegistry} from "../src/CCABidRegistry.sol";
import {BidPod} from "../src/BidPod.sol";
import {ERC721Minimal} from "../src/ERC721Minimal.sol";
import {SafeERC20Lite} from "../src/SafeERC20Lite.sol";
import {ICCA} from "../src/interfaces/ICCA.sol";

/// @title Audit PoCs and hardening regressions for Hokora (local, offline).
/// @dev `MockCCA` reproduces the CCA v2.1.0 surface Hokora touches so these tests stay deterministic
///      and RPC-free. Its ERC20 pull is a line-for-line copy of ContinuousClearingAuction.submitBid
///      using the same solady `SafeTransferLib.permit2TransferFrom`, executed against the canonical
///      Permit2 runtime bytecode etched by permit2/test/utils/DeployPermit2.sol.
contract AuditPoCTest is Test {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint256 constant P2 = 1100 << 96; // "tick 2" price
    uint64 constant DURATION = 100;
    uint64 constant CLAIM_OFFSET = 10;

    MockERC20 token;
    MockCCA auction;
    CCABidVaultFactory factory;
    CCABidRegistry registry;

    address seller = makeAddr("seller");
    address buyer = makeAddr("buyer");
    address outsider = makeAddr("outsider");
    address alt = makeAddr("alt");
    address victim = makeAddr("victim");

    function setUp() public {
        vm.roll(1_000);
        token = new MockERC20();
        auction = _newAuction(address(token), address(0));
        factory = new CCABidVaultFactory(address(0));
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);
    }

    // ================================================================ helpers

    function _newAuction(address tok, address cur) internal returns (MockCCA a) {
        a = new MockCCA(tok, cur, uint64(block.number), uint64(block.number) + DURATION, uint64(block.number) + DURATION + CLAIM_OFFSET);
        MockERC20(tok).mint(address(a), 1_000_000e18);
    }

    function _createClaim(address who, uint128 amount) internal returns (uint256 tokenId, address pod, uint256 bidId) {
        vm.deal(who, who.balance + amount);
        vm.prank(who);
        (tokenId, pod, bidId) = registry.createPodAndBid{value: amount}(address(auction), P2, amount, "");
    }

    function _end() internal {
        vm.roll(auction.endBlock());
    }

    function _openClaims() internal {
        vm.roll(auction.claimBlock());
    }

    function _state(uint256 id) internal view returns (CCABidRegistry.ClaimState st) {
        (,,, st,) = registry.claims(id);
    }

    function _listing(uint256 id) internal view returns (bool listed, uint256 askPrice, address listedSeller) {
        (, askPrice, listed,, listedSeller) = registry.claims(id);
    }

    // ================================================================ SC-01/02/03 — hardening regressions

    function test_SC01_safeTransfer_acceptsReceiverWithTrailingBytes() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        LongReturnReceiver receiver = new LongReturnReceiver();

        vm.prank(seller);
        registry.safeTransferFrom(seller, address(receiver), tokenId);
        assertEq(registry.ownerOf(tokenId), address(receiver));
    }

    function test_SC02_zeroAmount_revertsBeforeClone() public {
        uint256 nextBefore = registry.nextTokenId();
        vm.prank(seller);
        vm.expectRevert(CCABidRegistry.IncorrectPayment.selector);
        registry.createPodAndBid(address(auction), P2, 0, "");

        assertEq(registry.nextTokenId(), nextBefore);
        assertEq(registry.totalSupply(), 0);
    }

    function test_SC02_allowlistedEOA_revertsInvalidAuction() public {
        address eoa = makeAddr("notAContract");
        factory.setAuctionAllowed(eoa, true);

        vm.deal(seller, 1 ether);
        vm.prank(seller);
        vm.expectRevert(CCABidRegistry.InvalidAuction.selector);
        registry.createPodAndBid{value: 1 ether}(eoa, P2, 1 ether, "");
    }

    function test_SC02_wrongBidOwner_revertsAndDoesNotMint() public {
        auction.setBidOwnerOverride(outsider, true);
        vm.deal(seller, 1 ether);
        vm.prank(seller);
        vm.expectRevert(BidPod.InvalidBidOwner.selector);
        registry.createPodAndBid{value: 1 ether}(address(auction), P2, 1 ether, "");

        assertEq(registry.totalSupply(), 0);
        assertEq(registry.nextTokenId(), 1);
    }

    function test_SC02_threeArgBuy_wrongAuction_reverts() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        vm.prank(seller);
        registry.list(tokenId, 1 ether);

        vm.deal(buyer, 1 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.WrongAuction.selector);
        registry.buyBidClaim{value: 1 ether}(tokenId, 1 ether, makeAddr("wrongCCA"));
    }

    function test_SC03_reentrantReceiver_cannotTransferFromCallback() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        ReentrantReceiver receiver = new ReentrantReceiver(registry, outsider);

        vm.prank(seller);
        registry.safeTransferFrom(seller, address(receiver), tokenId);

        assertFalse(receiver.reentered(), "callback transfer was rejected");
        assertEq(registry.ownerOf(tokenId), address(receiver), "ownership stays with receiver");
    }

    function test_SC05_exitCheckpointsBeforeGraduationRead() public {
        (uint256 tokenId,, uint256 bidId) = _createClaim(seller, 10 ether);
        auction.setGraduated(true, P2);
        auction.setOutcome(bidId, 500e18, 6 ether);
        auction.setRequireCheckpoint(true);

        _end();
        registry.exit(tokenId, 0, 0);
        assertTrue(auction.checkpointed(), "exit checkpointed before graduation read");
    }

    function test_SC05_withdrawCheckpointsBeforeGraduationRead() public {
        (uint256 tokenId,,) = _createClaim(seller, 5 ether);
        auction.setGraduated(false, 0);
        auction.setRequireCheckpoint(true);

        _end();
        registry.withdraw(tokenId);
        assertTrue(auction.checkpointed(), "withdraw checkpointed before graduation read");
    }

    function test_SC06_implementationIsLocked() public {
        BidPod implementation = new BidPod();
        assertEq(implementation.registry(), address(1));
    }

    function test_SC06_firstBidIdZeroStillMarksSubmitted() public {
        (, address pod,) = _createClaim(seller, 1 ether);
        assertEq(BidPod(payable(pod)).bidId(), 0, "first CCA bid id is zero");
        assertTrue(BidPod(payable(pod)).bidSubmitted());

        vm.prank(address(registry));
        vm.expectRevert(BidPod.BidAlreadyWithdrawn.selector);
        BidPod(payable(pod)).submitWrappedBid(P2, 1 ether, "");
    }

    // ================================================================ C1 — ERC20 currency path

    /// @notice The pod must fund Permit2 and approve the CCA before an ERC20 bid is pulled.
    function test_C1_erc20CreatePodAndBid_succeeds_withRealPermit2() public {
        new DeployPermit2().deployPermit2();
        assertGt(PERMIT2.code.length, 0, "permit2 etched");

        MockERC20 usdc = new MockERC20();
        MockCCA ercAuction = _newAuction(address(token), address(usdc));
        CCABidVaultFactory ercFactory = new CCABidVaultFactory(address(usdc));
        CCABidRegistry r = CCABidRegistry(payable(ercFactory.REGISTRY()));
        ercFactory.setAuctionAllowed(address(ercAuction), true);

        uint128 amount = 10_000e18;
        usdc.mint(seller, 2 * uint256(amount));
        vm.startPrank(seller);
        usdc.approve(address(r), amount);
        (uint256 tokenId, address pod, uint256 bidId) = r.createPodAndBid(address(ercAuction), P2, amount, "");
        vm.stopPrank();

        assertEq(r.ownerOf(tokenId), seller);
        assertEq(BidPod(payable(pod)).cca(), address(ercAuction));
        assertEq(ercAuction.bids(bidId).owner, pod, "pod owns the CCA bid");
        assertEq(usdc.balanceOf(seller), amount, "seller funded one bid");
        assertEq(usdc.balanceOf(address(ercAuction)), amount, "CCA received currency");
        assertEq(usdc.balanceOf(pod), 0, "pod emptied");
        assertEq(usdc.allowance(pod, PERMIT2), 0, "token approval consumed");
        (uint160 allowed,,) = IPermit2Approve(PERMIT2).allowance(pod, address(usdc), address(ercAuction));
        assertEq(allowed, 0, "Permit2 allowance consumed");
    }

    /// @notice Same on a chain without Permit2 (solady treats a code-less PERMIT2 as failure).
    function test_C1_erc20CreatePodAndBid_reverts_noPermit2() public {
        MockERC20 usdc = new MockERC20();
        MockCCA ercAuction = _newAuction(address(token), address(usdc));
        CCABidVaultFactory ercFactory = new CCABidVaultFactory(address(usdc));
        CCABidRegistry r = CCABidRegistry(payable(ercFactory.REGISTRY()));
        ercFactory.setAuctionAllowed(address(ercAuction), true);

        usdc.mint(seller, 1e18);
        vm.startPrank(seller);
        usdc.approve(address(r), 1e18);
        vm.expectRevert();
        r.createPodAndBid(address(ercAuction), P2, 1e18, "");
        vm.stopPrank();
    }

    /// @notice No-return ERC20 currency must work through both Permit2 and the refund path.
    function test_C1_noReturnERC20Currency_refundsSuccessfully() public {
        new DeployPermit2().deployPermit2();
        NoReturnToken nrt = new NoReturnToken();
        MockCCA ercAuction = _newAuction(address(token), address(nrt));
        CCABidVaultFactory ercFactory = new CCABidVaultFactory(address(nrt));
        CCABidRegistry r = CCABidRegistry(payable(ercFactory.REGISTRY()));
        ercFactory.setAuctionAllowed(address(ercAuction), true);

        uint128 amount = 10 ether;
        nrt.mint(seller, amount);
        vm.startPrank(seller);
        nrt.approve(address(r), amount);
        (uint256 tokenId, address pod,) = r.createPodAndBid(address(ercAuction), P2, amount, "");
        vm.stopPrank();

        vm.roll(ercAuction.endBlock());
        assertEq(r.withdraw(tokenId), amount);
        assertEq(nrt.balanceOf(seller), amount, "no-return currency refunded");
        assertEq(nrt.balanceOf(pod), 0, "pod emptied");
    }

    /// @notice Marketplace purchases must also accept no-return ERC20 currency.
    function test_C1_noReturnERC20Currency_buyBidClaim_succeeds() public {
        new DeployPermit2().deployPermit2();
        NoReturnToken nrt = new NoReturnToken();
        MockCCA ercAuction = _newAuction(address(token), address(nrt));
        CCABidVaultFactory ercFactory = new CCABidVaultFactory(address(nrt));
        CCABidRegistry r = CCABidRegistry(payable(ercFactory.REGISTRY()));
        ercFactory.setAuctionAllowed(address(ercAuction), true);

        uint128 amount = 10 ether;
        nrt.mint(seller, amount);
        vm.prank(seller);
        nrt.approve(address(r), amount);
        vm.prank(seller);
        (uint256 tokenId,,) = r.createPodAndBid(address(ercAuction), P2, amount, "");

        vm.prank(seller);
        r.list(tokenId, 1 ether);
        nrt.mint(buyer, 1 ether);
        vm.prank(buyer);
        nrt.approve(address(r), 1 ether);
        vm.prank(buyer);
        r.buyBidClaim(tokenId, 1 ether);

        assertEq(r.ownerOf(tokenId), buyer);
        assertEq(nrt.balanceOf(seller), 1 ether, "seller received no-return currency");
        assertEq(nrt.balanceOf(buyer), 0);
        assertEq(nrt.balanceOf(address(ercAuction)), amount, "bid remains escrowed in the CCA");
    }

    // ================================================================ C2 — arbitrary CCA

    function test_C2_unapprovedCCA_revertsBeforeClone() public {
        address attacker = makeAddr("attacker");
        FakeCCA fake = new FakeCCA(attacker, address(token));
        uint256 nextTokenIdBefore = registry.nextTokenId();

        vm.deal(attacker, 20 ether);
        vm.prank(attacker);
        vm.expectRevert(CCABidRegistry.AuctionNotAllowed.selector);
        registry.createPodAndBid{value: 20 ether}(address(fake), P2, 20 ether, "");

        assertEq(registry.nextTokenId(), nextTokenIdBefore, "token id not consumed");
        assertEq(registry.totalSupply(), 0, "no counterfeit claim minted");
        assertEq(attacker.balance, 20 ether, "escrow returned");
    }

    function test_C2_ownerApprovedCCA_succeeds() public {
        (uint256 tokenId, address pod,) = _createClaim(seller, 1 ether);
        assertEq(registry.ownerOf(tokenId), seller);
        assertEq(BidPod(payable(pod)).cca(), address(auction));
    }

    function test_C2_nonOwnerCannotAllowCCA() public {
        FakeCCA fake = new FakeCCA(makeAddr("attacker"), address(token));
        vm.prank(outsider);
        vm.expectRevert(CCABidVaultFactory.OnlyOwner.selector);
        factory.setAuctionAllowed(address(fake), true);
        assertFalse(registry.allowedAuction(address(fake)));
    }

    function test_C2_directRegistryAllowlistCall_reverts() public {
        assertEq(factory.OWNER(), address(this), "test contract owns the Hokora factory");
        vm.expectRevert(CCABidRegistry.OnlyOwner.selector);
        registry.setAuctionAllowed(address(auction), false);

        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.OnlyOwner.selector);
        registry.setAuctionAllowed(address(auction), false);
    }

    function test_C2_zeroAuction_reverts() public {
        vm.expectRevert(CCABidRegistry.InvalidAuction.selector);
        factory.setAuctionAllowed(address(0), true);
    }

    function test_C2_revokedAuction_blocksNewBidsButAllowsWithdraw() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        factory.setAuctionAllowed(address(auction), false);

        vm.deal(seller, 1 ether);
        vm.prank(seller);
        vm.expectRevert(CCABidRegistry.AuctionNotAllowed.selector);
        registry.createPodAndBid{value: 1 ether}(address(auction), P2, 1 ether, "");

        _end();
        assertEq(registry.withdraw(tokenId), 1 ether, "existing claim still refunds");
    }

    function test_C2_revokedAuction_allowsExitAndFinalize() public {
        (uint256 tokenId,, uint256 bidId) = _createClaim(seller, 10 ether);
        auction.setGraduated(true, P2);
        auction.setOutcome(bidId, 500e18, 6 ether);
        factory.setAuctionAllowed(address(auction), false);

        _end();
        registry.exit(tokenId, 0, 0);
        _openClaims();
        (uint256 tokensOut, uint256 currencyOut) = registry.finalize(tokenId);
        assertEq(tokensOut, 500e18);
        assertEq(currencyOut, 4 ether);
    }

    // ================================================================ C3 — settle-then-sell reentrancy

    function test_C3_settleThenSell_viaReentrantTransfer_finalize() public {
        OfferBook book = new OfferBook(registry);
        SettleThenSellHolder holder = new SettleThenSellHolder(registry, book);

        (uint256 tokenId,, uint256 bidId) = _createClaim(address(holder), 10 ether);
        holder.approveBook();
        // graduated; bid partially filled: 500 tokens for 6 ETH, 4 ETH refund
        auction.setGraduated(true, P2);
        auction.setOutcome(bidId, 500e18, 6 ether);

        vm.deal(victim, 4 ether);
        vm.prank(victim);
        book.makeOffer{value: 4 ether}(tokenId); // standing offer on an external market

        _end();
        registry.exit(tokenId, 0, 0);
        _openClaims();

        holder.arm(tokenId);
        (uint256 tokensOut, uint256 currencyOut) = registry.finalize(tokenId);
        assertEq(tokensOut, 500e18);
        assertEq(currencyOut, 4 ether);

        assertFalse(holder.sold(), "NFT cannot be sold inside the ETH callback");
        assertFalse(holder.approved(), "approval reentrancy was rejected");
        assertEq(token.balanceOf(address(holder)), 500e18, "holder got the tokens");
        assertEq(address(holder).balance, 4 ether, "holder got only the refund");
        assertEq(victim.balance, 0, "victim did not pay");
        assertEq(book.offerAmt(tokenId), 4 ether, "offer remains recorded");
        assertEq(address(book).balance, 4 ether, "book still holds the victim offer");
        assertEq(token.balanceOf(victim), 0, "victim got no tokens");
        assertEq(registry.balanceOf(victim), 0, "claim burned");
        vm.expectRevert(bytes4(keccak256("TokenDoesNotExist()")));
        registry.ownerOf(tokenId);
    }

    function test_C3_settleThenSell_viaReentrantTransfer_withdraw() public {
        OfferBook book = new OfferBook(registry);
        SettleThenSellHolder holder = new SettleThenSellHolder(registry, book);

        (uint256 tokenId,,) = _createClaim(address(holder), 5 ether); // auction never graduates
        holder.approveBook();
        vm.deal(victim, 4 ether);
        vm.prank(victim);
        book.makeOffer{value: 4 ether}(tokenId);

        _end();
        holder.arm(tokenId);
        assertEq(registry.withdraw(tokenId), 5 ether);
        assertFalse(holder.sold(), "NFT cannot be sold inside the ETH callback");
        assertFalse(holder.approved(), "approval reentrancy was rejected");
        assertEq(address(holder).balance, 5 ether, "holder got only the refund");
        assertEq(victim.balance, 0, "victim did not pay");
        assertEq(book.offerAmt(tokenId), 4 ether, "offer remains recorded");
        assertEq(address(book).balance, 4 ether, "book still holds the victim offer");
        assertEq(registry.balanceOf(victim), 0, "claim burned");
    }

    // ================================================================ C4 — safeTransferFrom receiver check

    function test_C4_safeTransfer_toStandardReceiver_succeeds() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        StandardReceiver r = new StandardReceiver();

        vm.prank(seller);
        registry.safeTransferFrom(seller, address(r), tokenId);
        assertEq(registry.ownerOf(tokenId), address(r));

        vm.prank(address(r));
        registry.safeTransferFrom(address(r), seller, tokenId);
        vm.prank(seller);
        registry.safeTransferFrom(seller, address(r), tokenId, hex"01");
        assertEq(registry.ownerOf(tokenId), address(r), "both overloads accept the ERC-721 selector");
    }

    function test_C4_safeTransfer_toStatefulReceiver_succeeds() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        StatefulReceiver r = new StatefulReceiver();

        vm.prank(seller);
        registry.safeTransferFrom(seller, address(r), tokenId, hex"01");
        assertEq(r.received(), 1, "receiver hook may write state");
        assertEq(registry.ownerOf(tokenId), address(r));
    }

    function test_C4_safeTransfer_toNonReceiverWithFallback_reverts() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        SilentFallback sink = new SilentFallback();

        vm.prank(seller);
        vm.expectRevert(ERC721Minimal.InvalidReceiver.selector);
        registry.safeTransferFrom(seller, address(sink), tokenId);
        assertEq(registry.ownerOf(tokenId), seller, "failed hook rolls back the transfer");
    }

    function test_C4_safeTransfer_toWrongReturnReceiver_reverts() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        WrongReturnReceiver r = new WrongReturnReceiver();

        vm.prank(seller);
        vm.expectRevert(ERC721Minimal.InvalidReceiver.selector);
        registry.safeTransferFrom(seller, address(r), tokenId);
        assertEq(registry.ownerOf(tokenId), seller);
    }

    function test_C4_safeTransfer_toEOA_succeeds() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        address eoa = makeAddr("eoa");

        vm.prank(seller);
        registry.safeTransferFrom(seller, eoa, tokenId);
        assertEq(registry.ownerOf(tokenId), eoa);
    }

    function test_C4_safeTransfer_toContractWithoutFallback_reverts() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        NoFallbackReceiver sink = new NoFallbackReceiver();

        vm.prank(seller);
        vm.expectRevert(ERC721Minimal.InvalidReceiver.selector);
        registry.safeTransferFrom(seller, address(sink), tokenId);
        assertEq(registry.ownerOf(tokenId), seller);
    }

    function test_C4_safeTransfer_toRevertingReceiver_reverts() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);
        RevertingReceiver r = new RevertingReceiver();

        vm.prank(seller);
        vm.expectRevert(ERC721Minimal.InvalidReceiver.selector);
        registry.safeTransferFrom(seller, address(r), tokenId, hex"01");
        assertEq(registry.ownerOf(tokenId), seller);
    }

    // ================================================================ CRIT-01 — ERC-721 authorization

    function test_CRIT01_outsiderThreeArgSafeTransfer_revertsAndPreservesOwnership() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);

        vm.prank(outsider);
        vm.expectRevert(ERC721Minimal.NotTokenOwnerOrApproved.selector);
        registry.safeTransferFrom(seller, outsider, tokenId);

        assertEq(registry.ownerOf(tokenId), seller, "unauthorized transfer cannot move the claim");
    }

    function test_CRIT01_outsiderFourArgSafeTransfer_revertsAndPreservesOwnership() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);

        vm.prank(outsider);
        vm.expectRevert(ERC721Minimal.NotTokenOwnerOrApproved.selector);
        registry.safeTransferFrom(seller, outsider, tokenId, hex"01");

        assertEq(registry.ownerOf(tokenId), seller, "unauthorized data transfer cannot move the claim");
    }

    function test_CRIT01_approvedSpender_bothSafeTransferOverloads_succeed() public {
        (uint256 tokenId1,,) = _createClaim(seller, 1 ether);
        (uint256 tokenId2,,) = _createClaim(seller, 1 ether);

        vm.startPrank(seller);
        registry.approve(outsider, tokenId1);
        registry.approve(outsider, tokenId2);
        vm.stopPrank();

        vm.startPrank(outsider);
        registry.safeTransferFrom(seller, alt, tokenId1);
        registry.safeTransferFrom(seller, buyer, tokenId2, hex"01");
        vm.stopPrank();

        assertEq(registry.ownerOf(tokenId1), alt);
        assertEq(registry.ownerOf(tokenId2), buyer);
    }

    function test_CRIT01_operator_bothSafeTransferOverloads_succeed() public {
        (uint256 tokenId1,,) = _createClaim(seller, 1 ether);
        (uint256 tokenId2,,) = _createClaim(seller, 1 ether);

        vm.prank(seller);
        registry.setApprovalForAll(outsider, true);

        vm.startPrank(outsider);
        registry.safeTransferFrom(seller, alt, tokenId1);
        registry.safeTransferFrom(seller, buyer, tokenId2, hex"01");
        vm.stopPrank();

        assertEq(registry.ownerOf(tokenId1), alt);
        assertEq(registry.ownerOf(tokenId2), buyer);
    }

    function test_CRIT01_outsiderTransferFrom_revertsAndPreservesOwnership() public {
        (uint256 tokenId,,) = _createClaim(seller, 1 ether);

        vm.prank(outsider);
        vm.expectRevert(ERC721Minimal.NotTokenOwnerOrApproved.selector);
        registry.transferFrom(seller, outsider, tokenId);

        assertEq(registry.ownerOf(tokenId), seller, "unauthorized transferFrom cannot move the claim");
    }

    function test_CRIT01_approvedSpenderAndOperator_transferFrom_succeed() public {
        (uint256 tokenId1,,) = _createClaim(seller, 1 ether);
        (uint256 tokenId2,,) = _createClaim(seller, 1 ether);

        vm.prank(seller);
        registry.approve(outsider, tokenId1);
        vm.prank(outsider);
        registry.transferFrom(seller, alt, tokenId1);
        assertEq(registry.ownerOf(tokenId1), alt);

        vm.prank(seller);
        registry.setApprovalForAll(outsider, true);
        vm.prank(outsider);
        registry.transferFrom(seller, buyer, tokenId2);
        assertEq(registry.ownerOf(tokenId2), buyer);
    }

    // ================================================================ X2 — CEI + safe ERC20 hardening

    function test_X2_finalize_setsFinalizedBeforeCurrencyTransfer() public {
        new DeployPermit2().deployPermit2();
        FinalizeObserverToken currency = new FinalizeObserverToken();
        MockCCA ercAuction = _newAuction(address(token), address(currency));
        CCABidVaultFactory ercFactory = new CCABidVaultFactory(address(currency));
        CCABidRegistry r = CCABidRegistry(payable(ercFactory.REGISTRY()));
        ercFactory.setAuctionAllowed(address(ercAuction), true);

        uint128 amount = 10 ether;
        currency.mint(seller, amount);
        vm.startPrank(seller);
        currency.approve(address(r), amount);
        (uint256 tokenId, address pod, uint256 bidId) =
            r.createPodAndBid(address(ercAuction), P2, amount, "");
        vm.stopPrank();

        ercAuction.setGraduated(true, P2);
        ercAuction.setOutcome(bidId, 500e18, 6 ether);
        currency.setPod(pod);

        vm.roll(ercAuction.endBlock());
        r.exit(tokenId, 0, 0);
        currency.arm();
        vm.roll(ercAuction.claimBlock());
        r.finalize(tokenId);

        assertTrue(currency.observedFinalized(), "finalized must be visible before the payout call");
        assertEq(currency.balanceOf(seller), 4 ether, "currency refund still paid to holder");
    }

    function test_X2_safeERC20Lite_revertsForCodeLessToken() public {
        SafeERC20LiteHarness harness = new SafeERC20LiteHarness();

        vm.expectRevert(SafeERC20Lite.SafeERC20Failed.selector);
        harness.safeTransfer(makeAddr("codeLessToken"), seller, 1);
    }

    // ================================================================ C5 — stale listing revival

    function test_C5_listingClearedAfterRoundTrip() public {
        (uint256 tokenId,,) = _createClaim(seller, 20 ether);
        vm.prank(seller);
        registry.list(tokenId, 3 ether);

        vm.prank(seller);
        registry.transferFrom(seller, alt, tokenId);
        (bool listed, uint256 askPrice, address listedSeller) = _listing(tokenId);
        assertFalse(listed, "listing cleared on transfer");
        assertEq(askPrice, 0, "ask cleared on transfer");
        assertEq(listedSeller, address(0), "seller cleared on transfer");

        vm.prank(alt);
        registry.list(tokenId, 50 ether);
        vm.prank(alt);
        registry.transferFrom(alt, seller, tokenId);

        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.ClaimNotListed.selector);
        registry.buyBidClaim{value: 3 ether}(tokenId, 3 ether);

        vm.prank(seller);
        registry.list(tokenId, 3 ether);
        uint256 before = seller.balance;
        vm.prank(buyer);
        registry.buyBidClaim{value: 3 ether}(tokenId, 3 ether);
        assertEq(registry.ownerOf(tokenId), buyer, "fresh listing still buys");
        assertEq(seller.balance - before, 3 ether);
    }

    function test_C5_roundTripWithoutInterimListing_doesNotRevive() public {
        (uint256 tokenId,,) = _createClaim(seller, 20 ether);
        vm.prank(seller);
        registry.list(tokenId, 3 ether);

        vm.prank(seller);
        registry.transferFrom(seller, alt, tokenId);
        vm.prank(alt);
        registry.transferFrom(alt, seller, tokenId);

        (bool listed,,) = _listing(tokenId);
        assertFalse(listed, "old listing stays dead after a round-trip");
        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        vm.expectRevert(CCABidRegistry.ClaimNotListed.selector);
        registry.buyBidClaim{value: 3 ether}(tokenId, 3 ether);
    }

    function test_C5_listingCancelledEvent_onlyOnExternalTransfer() public {
        (uint256 tokenId,,) = _createClaim(seller, 20 ether);
        vm.prank(seller);
        registry.list(tokenId, 3 ether);

        vm.expectEmit(true, false, false, true, address(registry));
        emit CCABidRegistry.ClaimListingCancelled(tokenId);
        vm.prank(seller);
        registry.safeTransferFrom(seller, alt, tokenId);
        (bool listed, uint256 askPrice, address listedSeller) = _listing(tokenId);
        assertFalse(listed, "safeTransferFrom clears the listing");
        assertEq(askPrice, 0);
        assertEq(listedSeller, address(0));

        (uint256 buyId,,) = _createClaim(seller, 1 ether);
        vm.prank(seller);
        registry.list(buyId, 1 ether);
        vm.deal(buyer, 1 ether);
        vm.recordLogs();
        vm.prank(buyer);
        registry.buyBidClaim{value: 1 ether}(buyId, 1 ether);
        assertEq(_listingCancelledCount(vm.getRecordedLogs()), 0, "buyBidClaim must not emit a duplicate cancel");

        (uint256 withdrawId,,) = _createClaim(seller, 1 ether);
        vm.prank(seller);
        registry.list(withdrawId, 1 ether);
        _end();
        vm.recordLogs();
        registry.withdraw(withdrawId);
        assertEq(_listingCancelledCount(vm.getRecordedLogs()), 0, "withdraw must not emit a duplicate cancel");
    }

    function _listingCancelledCount(Vm.Log[] memory logs) internal pure returns (uint256 count) {
        bytes32 topic = keccak256("ClaimListingCancelled(uint256)");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) count++;
        }
    }

    // ================================================================ C6 — permissionless exit/withdraw

    /// @dev Bad hints / premature calls by a third party revert atomically; claim stays Active.
    function test_C6_outsiderBadHintsOrEarlyCalls_revertAtomically() public {
        (uint256 tokenId,, uint256 bidId) = _createClaim(seller, 10 ether);
        auction.setGraduated(true, P2); // bid at clearing, not outbid
        auction.setOutcome(bidId, 500e18, 6 ether);
        auction.setValidHints(bidId, 1_010, 1_020);

        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.NotClaimOwner.selector);
        registry.exit(tokenId, 0, 0);
        vm.prank(seller);
        vm.expectRevert(MockCCA.InvalidHint.selector);
        registry.exit(tokenId, 1_009, 1_020);
        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.SettlementTooEarly.selector);
        registry.withdraw(tokenId);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.Active), "still Active");
        assertEq(BidPod(payable(registry.podOf(tokenId))).exited(), false);

        // non-graduated auction: withdraw before end reverts
        (uint256 t2,,) = _createClaim(seller, 1 ether);
        auction.setGraduated(false, 0);
        vm.prank(outsider);
        vm.expectRevert(CCABidRegistry.SettlementTooEarly.selector);
        registry.withdraw(t2);

        // the owner may exit mid-auction with valid outbid hints; outsiders may finalize later
        auction.setGraduated(true, P2);
        vm.prank(seller);
        registry.exit(tokenId, 1_010, 1_020);
        _openClaims();
        vm.prank(outsider);
        registry.finalize(tokenId);
        assertEq(token.balanceOf(seller), 500e18);
        assertEq(seller.balance, 4 ether);
    }

    // ================================================================ X1 — no-return token locks settlement

    /// @notice A no-return ERC20 must settle instead of locking tokens and refund in the pod.
    function test_X1_noReturnToken_settlesSuccessfully() public {
        NoReturnToken nrt = new NoReturnToken();
        auction = new MockCCA(address(nrt), address(0), uint64(block.number), uint64(block.number) + DURATION, uint64(block.number) + DURATION + CLAIM_OFFSET);
        nrt.mint(address(auction), 1_000_000e18);
        factory.setAuctionAllowed(address(auction), true);

        (uint256 tokenId, address pod, uint256 bidId) = _createClaim(seller, 10 ether);
        auction.setGraduated(true, P2);
        auction.setOutcome(bidId, 500e18, 6 ether);
        _end();
        registry.exit(tokenId, 0, 0);
        _openClaims();

        (uint256 tokensOut, uint256 currencyOut) = registry.finalize(tokenId);
        assertEq(tokensOut, 500e18);
        assertEq(currencyOut, 4 ether);
        assertEq(nrt.balanceOf(seller), 500e18, "holder received no-return tokens");
        assertEq(nrt.balanceOf(pod), 0, "pod emptied");
        assertEq(pod.balance, 0, "refund swept");
        assertEq(seller.balance, 4 ether);
        assertEq(uint256(_state(tokenId)), uint256(CCABidRegistry.ClaimState.Settled));
    }

    /// @notice Full graduated partial-fill settlement with no-return token and currency.
    function test_X1_erc20Currency_partialFill_settlesTokenAndRefund() public {
        new DeployPermit2().deployPermit2();
        NoReturnToken outToken = new NoReturnToken();
        NoReturnToken currency = new NoReturnToken();
        auction = new MockCCA(
            address(outToken), address(currency), uint64(block.number),
            uint64(block.number) + DURATION, uint64(block.number) + DURATION + CLAIM_OFFSET
        );
        outToken.mint(address(auction), 1_000_000e18);
        factory = new CCABidVaultFactory(address(currency));
        registry = CCABidRegistry(payable(factory.REGISTRY()));
        factory.setAuctionAllowed(address(auction), true);

        uint128 amount = 10 ether;
        currency.mint(seller, amount);
        vm.prank(seller);
        currency.approve(address(registry), amount);
        vm.prank(seller);
        (uint256 tokenId, address pod, uint256 bidId) =
            registry.createPodAndBid(address(auction), P2, amount, "");

        auction.setGraduated(true, P2);
        auction.setOutcome(bidId, 500e18, 6 ether);
        _end();
        registry.exit(tokenId, 0, 0);
        _openClaims();

        (uint256 tokensOut, uint256 currencyOut) = registry.finalize(tokenId);
        assertEq(tokensOut, 500e18);
        assertEq(currencyOut, 4 ether);
        assertEq(outToken.balanceOf(seller), 500e18, "no-return token paid out");
        assertEq(currency.balanceOf(seller), 4 ether, "no-return currency refunded");
        assertEq(outToken.balanceOf(pod), 0);
        assertEq(currency.balanceOf(pod), 0);
    }
}

interface IFinalizedPod {
    function finalized() external view returns (bool);
}

/// @dev Currency token that records whether BidPod.finalized was already true during payout.
contract FinalizeObserverToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    IFinalizedPod public pod;
    bool public armed;
    bool public observedFinalized;

    function setPod(address pod_) external {
        pod = IFinalizedPod(pod_);
    }

    function arm() external {
        armed = true;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        if (armed) observedFinalized = pod.finalized();
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract SafeERC20LiteHarness {
    function safeTransfer(address token, address to, uint256 amount) external {
        SafeERC20Lite.safeTransfer(token, to, amount);
    }
}

// ==================================================================== mocks

interface IPermit2Approve {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
    function allowance(address user, address token, address spender) external view returns (uint160 amount, uint48 expiration, uint48 nonce);
}

/// @dev Minimal model of CCA v2.1.0 for the Hokora surface. Outcomes (fill/spent) are set by the test.
contract MockCCA {
    error AuctionIsOver();
    error AuctionNotOver();
    error InvalidAmount();
    error CurrencyIsNotNative();
    error BidAlreadyExited();
    error CannotExitBid();
    error CannotPartiallyExitBidBeforeEndBlock();
    error CannotPartiallyExitBidBeforeGraduation();
    error InvalidHint();
    error NotClaimable();
    error CheckpointRequired();

    address public immutable token;
    address public immutable currency;
    uint64 public immutable startBlock;
    uint64 public immutable endBlock;
    uint64 public immutable claimBlock;
    bool internal _isGraduated;
    bool public requireCheckpoint;
    bool public checkpointed;
    uint256 internal _clearingPrice;
    uint256 nextBidId;
    address public bidOwnerOverride;
    bool public useBidOwnerOverride;
    mapping(uint256 => ICCA.Bid) internal _bids;
    mapping(uint256 => uint256) outcomeFill;
    mapping(uint256 => uint256) outcomeSpent;
    mapping(uint256 => uint64[2]) hints;

    constructor(address t, address c, uint64 s, uint64 e, uint64 cl) {
        token = t;
        currency = c;
        startBlock = s;
        endBlock = e;
        claimBlock = cl;
    }

    function setGraduated(bool g, uint256 cp) external {
        _isGraduated = g;
        _clearingPrice = cp;
    }

    function setBidOwnerOverride(address owner, bool enabled) external {
        bidOwnerOverride = owner;
        useBidOwnerOverride = enabled;
    }

    function setRequireCheckpoint(bool required) external {
        requireCheckpoint = required;
        checkpointed = false;
    }

    function setOutcome(uint256 id, uint256 fill, uint256 spent) external {
        outcomeFill[id] = fill;
        outcomeSpent[id] = spent;
    }

    function isGraduated() external view returns (bool) {
        if (requireCheckpoint && !checkpointed) revert CheckpointRequired();
        return _isGraduated;
    }

    function clearingPrice() external view returns (uint256) {
        if (requireCheckpoint && !checkpointed) revert CheckpointRequired();
        return _clearingPrice;
    }

    function setValidHints(uint256 id, uint64 lastFull, uint64 outbid) external {
        hints[id] = [lastFull, outbid];
    }

    function bids(uint256 id) external view returns (ICCA.Bid memory) {
        return _bids[id];
    }

    function submitBid(uint256 maxPrice, uint128 amount, address owner, bytes calldata) external payable returns (uint256 id) {
        if (block.number >= endBlock) revert AuctionIsOver();
        // ---- verbatim from ContinuousClearingAuction.submitBid L475-L480 ----
        if (currency == address(0)) {
            if (msg.value != amount) revert InvalidAmount();
        } else {
            if (msg.value != 0) revert CurrencyIsNotNative();
            SafeTransferLib.permit2TransferFrom(currency, msg.sender, address(this), amount);
        }
        id = nextBidId++;
        address bidOwner = useBidOwnerOverride ? bidOwnerOverride : owner;
        _bids[id] = ICCA.Bid(uint64(block.number), 0, 0, maxPrice, bidOwner, uint256(amount) << 96, 0);
    }

    function exitBid(uint256 id) external {
        if (block.number < endBlock) revert AuctionNotOver();
        ICCA.Bid storage b = _bids[id];
        if (b.exitedBlock != 0) revert BidAlreadyExited();
        if (!_isGraduated) return _exit(id, 0, 0);
        if (b.maxPrice <= _clearingPrice) revert CannotExitBid();
        _exit(id, outcomeFill[id], outcomeSpent[id]);
    }

    function exitPartiallyFilledBid(uint256 id, uint64 lastFull, uint64 outbid) external {
        ICCA.Bid storage b = _bids[id];
        if (b.exitedBlock != 0) revert BidAlreadyExited();
        if (!_isGraduated) {
            if (block.number >= endBlock) return _exit(id, 0, 0);
            revert CannotPartiallyExitBidBeforeGraduation();
        }
        if (outbid == 0 && block.number < endBlock) revert CannotPartiallyExitBidBeforeEndBlock();
        if (hints[id][0] != 0 && (hints[id][0] != lastFull || hints[id][1] != outbid)) revert InvalidHint();
        _exit(id, outcomeFill[id], outcomeSpent[id]);
    }

    function _exit(uint256 id, uint256 fill, uint256 spent) internal {
        ICCA.Bid storage b = _bids[id];
        uint256 refund = (b.amountQ96 >> 96) - spent;
        b.tokensFilled = fill;
        b.exitedBlock = uint64(block.number);
        if (refund > 0) {
            if (currency == address(0)) SafeTransferLib.safeTransferETH(b.owner, refund);
            else SafeTransferLib.safeTransfer(currency, b.owner, refund);
        }
    }

    function checkpoint() external returns (ICCA.Checkpoint memory c) {
        checkpointed = true;
        return c;
    }

    function claimTokens(uint256 id) external {
        if (block.number < claimBlock || !_isGraduated) revert NotClaimable();
        ICCA.Bid storage b = _bids[id];
        if (b.exitedBlock == 0) revert NotClaimable();
        uint256 f = b.tokensFilled;
        b.tokensFilled = 0;
        if (f > 0) SafeTransferLib.safeTransfer(token, b.owner, f); // CCA's transfer accepts no-return tokens
    }
}

contract MockERC20 {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        if (allowance[f][msg.sender] != type(uint256).max) allowance[f][msg.sender] -= a;
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}

/// @dev USDT-style: transfer returns nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address spender, uint256 a) external {
        allowance[msg.sender][spender] = a;
    }

    function transfer(address to, uint256 a) external {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
    }

    function transferFrom(address from, address to, uint256 a) external {
        if (allowance[from][msg.sender] != type(uint256).max) allowance[from][msg.sender] -= a;
        balanceOf[from] -= a;
        balanceOf[to] += a;
    }
}

/// @dev Malicious "CCA": passes createPodAndBid's checks, returns the escrow, reports nothing owed.
contract FakeCCA {
    address public immutable attacker;
    address public immutable token;
    uint64 public endBlock;
    bool rugged;

    constructor(address a, address t) {
        attacker = a;
        token = t;
        endBlock = uint64(block.number + 1_000_000);
    }

    function currency() external pure returns (address) {
        return address(0);
    }

    function rug() external {
        rugged = true;
        endBlock = uint64(block.number);
    }

    function submitBid(uint256, uint128, address, bytes calldata) external payable returns (uint256) {
        (bool ok,) = attacker.call{value: msg.value}("");
        require(ok);
        return 1;
    }

    function bids(uint256) external view returns (ICCA.Bid memory b) {
        b.startBlock = 1;
        b.maxPrice = 1100 << 96;
        b.owner = msg.sender;
        b.amountQ96 = uint256(20 ether) << 96;
        b.exitedBlock = rugged ? 1 : 0;
    }

    function isGraduated() external pure returns (bool) {
        return false;
    }

    function clearingPrice() external pure returns (uint256) {
        return 1000 << 96;
    }

    function claimBlock() external view returns (uint64) {
        return endBlock;
    }

    function exitBid(uint256) external {}
    function exitPartiallyFilledBid(uint256, uint64, uint64) external {}
    function checkpoint() external {}
    function claimTokens(uint256) external {}
}

/// @dev Minimal external offer book: a buyer escrows ETH for a tokenId; the current owner accepts,
///      the book pulls the NFT (transferFrom) to the offerer and pays the owner.
contract OfferBook {
    CCABidRegistry immutable reg;
    mapping(uint256 => address) public offerer;
    mapping(uint256 => uint256) public offerAmt;

    constructor(CCABidRegistry r) {
        reg = r;
    }

    function makeOffer(uint256 id) external payable {
        offerer[id] = msg.sender;
        offerAmt[id] = msg.value;
    }

    function accept(uint256 id) external {
        address to = offerer[id];
        uint256 v = offerAmt[id];
        require(to != address(0) && reg.ownerOf(id) == msg.sender, "no offer / not owner");
        delete offerer[id];
        delete offerAmt[id];
        reg.transferFrom(msg.sender, to, id);
        (bool ok,) = msg.sender.call{value: v}("");
        require(ok);
    }
}

contract SettleThenSellHolder {
    CCABidRegistry immutable reg;
    OfferBook immutable book;
    uint256 id;
    bool armed;
    bool public sold;
    bool public approved;

    constructor(CCABidRegistry r, OfferBook b) {
        reg = r;
        book = b;
    }

    function approveBook() external {
        reg.setApprovalForAll(address(book), true);
    }

    function arm(uint256 id_) external {
        id = id_;
        armed = true;
    }

    receive() external payable {
        if (armed && msg.sender != address(book)) {
            armed = false;
            try reg.setApprovalForAll(address(book), true) {
                approved = true;
            } catch {
                approved = false;
            }
            try book.accept(id) {
                sold = true;
            } catch {
                sold = false;
            }
        }
    }
}

contract LongReturnReceiver {
    fallback() external {
        assembly {
            mstore(0, shl(224, 0x150b7a02))
            mstore(32, 1)
            return(0, 64)
        }
    }
}

contract ReentrantReceiver {
    CCABidRegistry immutable reg;
    address immutable attacker;
    bool public reentered;

    constructor(CCABidRegistry r, address a) {
        reg = r;
        attacker = a;
    }

    function onERC721Received(address, address, uint256 tokenId, bytes calldata) external returns (bytes4) {
        try reg.transferFrom(address(this), attacker, tokenId) {
            reentered = true;
        } catch {
            reentered = false;
        }
        return this.onERC721Received.selector;
    }
}

contract StandardReceiver {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector; // 0x150b7a02
    }
}

contract StatefulReceiver {
    uint256 public received;

    function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4) {
        received++;
        return this.onERC721Received.selector;
    }
}

contract SilentFallback {
    fallback() external {}
}

contract WrongReturnReceiver {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return 0xdeadbeef;
    }
}

contract NoFallbackReceiver {}

contract RevertingReceiver {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        revert("no receive");
    }
}
