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
    address public immutable POD_IMPLEMENTATION;
    address public immutable REGISTRY;

    event RegistryDeployed(address indexed registry, address indexed podImplementation, address currency);

    constructor(address currency) {
        BidPod impl = new BidPod();
        CCABidRegistry registry = new CCABidRegistry(currency, address(impl));

        POD_IMPLEMENTATION = address(impl);
        REGISTRY = address(registry);

        emit RegistryDeployed(address(registry), address(impl), currency);
    }
}
