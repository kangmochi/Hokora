// SPDX-License-Identifier: MIT

// Local fork smoke test: proves the deployed auction is funded and accepts a bid.
// Reads PRIVATE_KEY from the environment; never commit a real key.
import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {ContinuousClearingAuction} from "cca/src/ContinuousClearingAuction.sol";
import {AuctionParameters} from "cca/src/interfaces/IContinuousClearingAuction.sol";
import {CCABidVaultFactory} from "../src/CCABidVaultFactory.sol";
import {CCABidRegistry} from "../src/CCABidRegistry.sol";

contract Smoke is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        vm.deal(deployer, 10 ether);

        vm.startBroadcast(pk);
        CCABidVaultFactory hokora = new CCABidVaultFactory(address(0));
        CCABidRegistry registry = CCABidRegistry(payable(hokora.REGISTRY()));

        SmokeToken t = new SmokeToken();
        t.mint(deployer, 1_000_000e18);

        uint64 start = uint64(block.number + 8);
        AuctionParameters memory p = AuctionParameters({
            currency: address(0),
            tokensRecipient: deployer,
            fundsRecipient: deployer,
            startBlock: start,
            endBlock: start + 40,
            claimBlock: start + 45,
            tickSpacing: 1e10,
            validationHook: address(0),
            floorPrice: 1e12,
            requiredCurrencyRaised: 1,
            auctionStepsData: abi.encodePacked(uint24(250_000), uint40(40))
        });

        t.approve(address(0x000000001F26a0044BaA66024e7b6599c61963F8), 1_000_000e18);
        address auction = address(
            ContinuousClearingAuctionFactoryLike(0x000000001F26a0044BaA66024e7b6599c61963F8).create(
                address(t), 1_000_000e18, abi.encode(p), bytes32(block.timestamp)
            )
        );
        t.transfer(auction, 1_000_000e18);
        ContinuousClearingAuction(auction).onTokensReceived();
        hokora.setAuctionAllowed(auction, true);

        // claim through the registry: this is the critical path (pod submits the bid)
        vm.roll(uint64(block.number) + 8);
        (uint256 tokenId, address pod, uint256 bidId) =
            registry.createPodAndBid{value: 1e15}(auction, 1e15, 1e15, bytes(""));

        console.log("SMOKE auction ", auction);
        console.log("SMOKE tokenId ", tokenId);
        console.log("SMOKE bidId   ", bidId);
        console.log("SMOKE owner   ", ContinuousClearingAuction(auction).bids(bidId).owner);
        console.log("SMOKE pod     ", pod);
        vm.stopBroadcast();
    }
}

interface ContinuousClearingAuctionFactoryLike {
    function create(address token, uint256 amount, bytes calldata configData, bytes32 salt) external returns (address);
}

contract SmokeToken {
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
        allowance[f][msg.sender] -= a;
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}
