// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {ContinuousClearingAuctionFactory} from "cca/src/ContinuousClearingAuctionFactory.sol";
import {ContinuousClearingAuction} from "cca/src/ContinuousClearingAuction.sol";
import {AuctionParameters} from "cca/src/interfaces/IContinuousClearingAuction.sol";
import {CCABidVaultFactory} from "../src/CCABidVaultFactory.sol";
import {CCABidRegistry} from "../src/CCABidRegistry.sol";

/// @notice Deploys Hokora + one demo CCA auction on Sepolia.
/// @dev Gas budget: < 0.05 ETH total. A 30-block auction at 12s/block ends in ~6 min and claims
///      open 3 blocks later, so a full lifecycle fits in ~10 minutes without burning gas on waits.
contract Deploy is Script {
    // canonical Uniswap CCA factory on Sepolia (per blueprint)
    address constant CCA_FACTORY = 0x000000001F26a0044BaA66024e7b6599c61963F8;

    // auction shape
    uint64 constant AUCTION_BLOCKS = 40; // ~8 min at 12s/block (250k mps * 40 = 1e7)
    uint64 constant CLAIM_OFFSET = 5; // ~1 minute after end
    uint96 constant TOKEN_SUPPLY = 1_000_000e18;

    uint256 constant FLOOR_PRICE = 1e12; // Q96; tiny so a few wei of ETH moves the price
    uint256 constant TICK_SPACING = 1e10;

    function run() external returns (address registry, address auction, address token) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        console.log("deployer", deployer);
        console.log("balance ", deployer.balance);

        vm.startBroadcast(pk);

        // 1. Hokora core (pod impl + registry in one tx pair)
        CCABidVaultFactory hokora = new CCABidVaultFactory(address(0)); // native ETH market
        registry = hokora.REGISTRY();
        console.log("Hokora factory  ", address(hokora));
        console.log("Hokora registry ", registry);

        // 2. demo token
        DemoToken t = new DemoToken();
        token = address(t);
        t.mint(deployer, TOKEN_SUPPLY);
        console.log("Demo token      ", token);

        // 3. CCA auction through the canonical factory
        uint64 start = uint64(block.number + 8); // Sepolia broadcast latency: never start in the past
        uint64 half = AUCTION_BLOCKS / 2;
        AuctionParameters memory p = AuctionParameters({
            currency: address(0), // native ETH
            tokensRecipient: deployer,
            fundsRecipient: deployer,
            startBlock: start,
            endBlock: start + AUCTION_BLOCKS,
            claimBlock: start + AUCTION_BLOCKS + CLAIM_OFFSET,
            tickSpacing: TICK_SPACING,
            validationHook: address(0),
            floorPrice: FLOOR_PRICE,
            requiredCurrencyRaised: 1, // 1 wei: graduation is the only thing we exercise
            // two steps that sum to exactly 10_000_000 mps (the schedule denominator)
            auctionStepsData: abi.encodePacked(uint24(250_000), uint40(AUCTION_BLOCKS))
        });

        t.approve(CCA_FACTORY, TOKEN_SUPPLY);
        // salt is dynamic so repeated runs never collide on CREATE2
        bytes32 salt = bytes32(block.timestamp);
        address distributor = address(
            ContinuousClearingAuctionFactory(CCA_FACTORY).create(token, TOKEN_SUPPLY, abi.encode(p), salt)
        );
        auction = distributor;
        hokora.setAuctionAllowed(auction, true);
        console.log("CCA auction     ", auction);

        // `create()` does not pull the tokens: the auction must be funded and told about it,
        // otherwise every submitBid reverts TokensNotReceived.
        // NOTE: call through an explicit interface (not `ContinuousClearingAuction(address)`):
        // with the concrete type Foundry's broadcaster can leave these two calls with a null hash
        // and never send them, which silently leaves the auction unfunded.
        t.transfer(auction, TOKEN_SUPPLY);
        IAuctionLike(auction).onTokensReceived();

        require(IAuctionLike(auction).totalSupply() == TOKEN_SUPPLY, "auction tokens not received");
        require(t.balanceOf(auction) == TOKEN_SUPPLY, "auction not funded");
        console.log("tokens delivered", TOKEN_SUPPLY);

        vm.stopBroadcast();
    }
}

interface IAuctionLike {
    function onTokensReceived() external;
    function totalSupply() external view returns (uint128);
}

contract DemoToken {
    string public name = "Hokora Demo";
    string public symbol = "HDEMO";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amt) external {
        balanceOf[to] += amt;
        totalSupply += amt;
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
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) allowance[from][msg.sender] = a - amt;
        balanceOf[from] -= amt;
        balanceOf[to] += amt;
        return true;
    }

    function transferOwnership(address) external pure returns (bool) {
        return false;
    }
}
