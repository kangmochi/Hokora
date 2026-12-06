// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20Minimal} from "./interfaces/ICCA.sol";

/// @notice Minimal no-return-compatible ERC20 helpers for the registry and pods.
library SafeERC20Lite {
    error SafeERC20Failed();

    function safeTransfer(address token, address to, uint256 amount) internal {
        _call(token, abi.encodeCall(IERC20Minimal.transfer, (to, amount)));
    }

    function safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        _call(token, abi.encodeCall(IERC20Minimal.transferFrom, (from, to, amount)));
    }

    function safeApprove(address token, address spender, uint256 amount) internal {
        _call(token, abi.encodeCall(IERC20Minimal.approve, (spender, 0)));
        _call(token, abi.encodeCall(IERC20Minimal.approve, (spender, amount)));
    }

    function _call(address token, bytes memory data) private {
        if (token.code.length == 0) revert SafeERC20Failed();
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert SafeERC20Failed();
    }
}
