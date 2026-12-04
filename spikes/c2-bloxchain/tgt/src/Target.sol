// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
contract Target {
    uint256 public last;
    function doThing(uint256 v) external { last = v; }
    function otherThing() external { last = 999; }
}
