// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BidPod} from "./BidPod.sol";
import {CCABidRegistry} from "./CCABidRegistry.sol";

/// @title CCABidVaultFactory
/// @notice Deploys the shared pod implementation and the registry bound to it.
/// @dev Pods themselves are EIP-1167 clones created by the registry at bid time (cheap, atomic).
///      This factory only exists so deployment is one transaction and the wiring cannot be
///      misconfigured: registry -> POD_IMPL, and POD_IMPL's registry is fixed at deploy time.
contract CCABidVaultFactory {
    address public immutable OWNER;
    address public immutable POD_IMPLEMENTATION;
    address public immutable REGISTRY;

    error OnlyOwner();

    event RegistryDeployed(address indexed registry, address indexed podImplementation, address currency);
    event AuctionAllowedUpdated(address indexed auction, bool allowed);

    constructor(address currency) {
        OWNER = msg.sender;
        BidPod impl = new BidPod();
        CCABidRegistry registry = new CCABidRegistry(currency, address(impl));

        POD_IMPLEMENTATION = address(impl);
        REGISTRY = address(registry);

        emit RegistryDeployed(address(registry), address(impl), currency);
    }

    /// @notice Allow or revoke a CCA auction for this registry.
    function setAuctionAllowed(address auction, bool allowed) external {
        if (msg.sender != OWNER) revert OnlyOwner();
        CCABidRegistry(REGISTRY).setAuctionAllowed(auction, allowed);
        emit AuctionAllowedUpdated(auction, allowed);
    }
}
