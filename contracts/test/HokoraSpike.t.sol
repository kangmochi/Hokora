// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ContinuousClearingAuction} from "cca/src/ContinuousClearingAuction.sol";
import {AuctionParameters} from "cca/src/interfaces/IContinuousClearingAuction.sol";

/// Hokora spike C1 (kill-condition gate) — canonical CCA v2.1.0 on forked Sepolia state.
///
/// Design under test (post-correction): the pod never computes fills. `bids(bidId).tokensFilled`
/// is only read AFTER exit and BEFORE claim, i.e. inside finalize, to verify what the CCA owes.
/// Secondary-market trading uses the fixed askPrice only, so no on-chain fill math is needed.
contract SpikeT is Test {
    ContinuousClearingAuction auction;
    MockERC20 token;

    address pod = makeAddr("pod");
    address outsider = makeAddr("outsider");
    address cover = makeAddr("cover");

    uint128 constant SUPPLY = 1_000_000e18;
    uint64 constant DUR = 20;

    function setUp() public {
        string memory rpc = vm.envString("SEPOLIA_RPC_URL");
        uint256 forkBlock = vm.envOr("FORK_BLOCK", uint256(0));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        token = new MockERC20();
        auction = _deploy(1);
    }

    function _deploy(uint128 required) internal returns (ContinuousClearingAuction a) {
        AuctionParameters memory p = AuctionParameters({
            currency: address(0),
            tokensRecipient: address(this),
            fundsRecipient: address(this),
            startBlock: uint64(block.number),
            endBlock: uint64(block.number + DUR),
            claimBlock: uint64(block.number + DUR + 5),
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

    function _bid(address owner, uint256 maxPrice, uint128 amount) internal returns (uint256) {
        vm.deal(owner, amount);
        vm.prank(owner);
        return auction.submitBid{value: amount}(maxPrice, amount, owner, bytes(""));
    }

    // ---------------------------------------------------------------- P1
    function test_P1_podIsBidOwner() public {
        uint256 id = _bid(pod, 2e15, 20 ether);
        assertEq(auction.bids(id).owner, pod, "owner must be pod");
        assertEq(auction.bids(id).tokensFilled, 0, "no fill pre-exit");
    }

    // ---------------------------------------------------------------- P2
    /// exitPartiallyFilledBid (the outbid path) by an OUTSIDER, then permissionless claim into the pod.
    function test_P2_external_exit_then_permissionless_claim() public {
        _bid(cover, 2e15, 400 ether); // anchors clearing price at 2e15
        uint256 podBid = _bid(pod, 3e15, 100 ether);

        vm.roll(vm.getBlockNumber() + DUR);
        auction.checkpoint();
        assertTrue(auction.isGraduated(), "must graduate");
        assertEq(auction.bids(podBid).tokensFilled, 0, "pre-exit fill is 0 (post-exit read is required)");

        // outsider triggers the exit: payout must not depend on the caller
        vm.prank(outsider);
        auction.exitPartiallyFilledBid(podBid, uint64(auction.bids(podBid).startBlock), 0);
        uint256 filled = auction.bids(podBid).tokensFilled;
        assertGt(filled, 0, "tokensFilled readable after exit");

        vm.roll(vm.getBlockNumber() + 10);
        auction.checkpoint(); // end-block checkpoint required before claiming

        uint256 before = token.balanceOf(pod);
        vm.prank(outsider);
        auction.claimTokens(podBid); // permissionless: tokens go to bid.owner == pod
        assertEq(token.balanceOf(pod) - before, filled, "filled tokens land in the pod");
        assertEq(token.balanceOf(outsider), 0, "caller receives nothing");
        assertEq(auction.bids(podBid).tokensFilled, 0, "claim consumes the fill");
    }

    // ---------------------------------------------------------------- P3
    /// External exit AND external claim both happen before the registry/finalize step runs.
    function test_P3_external_exit_plus_claim_before_finalize() public {
        _bid(cover, 2e15, 400 ether);
        uint256 podBid = _bid(pod, 3e15, 100 ether);

        vm.roll(vm.getBlockNumber() + DUR);
        auction.checkpoint();

        vm.prank(outsider);
        auction.exitPartiallyFilledBid(podBid, uint64(auction.bids(podBid).startBlock), 0);

        vm.roll(vm.getBlockNumber() + 10);
        auction.checkpoint();
        vm.prank(outsider);
        auction.claimTokens(podBid);

        // Nothing is stranded in the CCA: the pod holds the tokens, a later finalize can sweep them.
        assertGt(token.balanceOf(pod), 0, "tokens already swept to the pod");
        assertEq(auction.bids(podBid).tokensFilled, 0, "claim consumed");
        assertEq(token.balanceOf(outsider), 0, "outsider empty-handed");
        assertEq(token.balanceOf(address(auction)), 0, "no residue at CCA");
    }

    // ---------------------------------------------------------------- P4
    /// Registry-side sequencing guards: claim before exit reverts; a second exit on the same
    /// bid can never settle twice (the CCA rejects it regardless of which check fires first).
    function test_P4_settlement_ordering_guards() public {
        _bid(cover, 2e15, 400 ether);
        uint256 podBid = _bid(pod, 3e15, 100 ether);

        vm.roll(vm.getBlockNumber() + DUR);
        auction.checkpoint();
        vm.roll(vm.getBlockNumber() + 10);
        auction.checkpoint();

        // 1) claim before exit is impossible
        vm.expectRevert();
        auction.claimTokens(podBid);

        // 2) exit once -> fill becomes readable (this is the number finalize verifies)
        uint64 hint = uint64(auction.bids(podBid).startBlock);
        auction.exitPartiallyFilledBid(podBid, hint, 0);
        uint256 filled = auction.bids(podBid).tokensFilled;
        assertGt(filled, 0, "fill readable only after exit");

        // 3) a second exit on the same bid must fail: no double settlement
        vm.expectRevert();
        auction.exitPartiallyFilledBid(podBid, hint, 0);

        // 4) the fill is unchanged by the rejected attempt
        assertEq(auction.bids(podBid).tokensFilled, filled, "fill not double-counted");
    }

    // ---------------------------------------------------------------- P5
    function test_P5_failed_auction_refunds_to_pod() public {
        auction = _deploy(type(uint128).max);
        uint256 podBid = _bid(pod, 3e15, 5 ether);

        vm.roll(vm.getBlockNumber() + DUR);
        auction.checkpoint();
        assertFalse(auction.isGraduated(), "must not graduate");

        uint256 before = pod.balance;
        auction.exitBid(podBid); // non-graduated: full refund path
        assertGt(pod.balance, before, "currency refunded to pod");
        assertEq(auction.bids(podBid).tokensFilled, 0, "no tokens on a failed auction");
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
