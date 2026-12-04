// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice The slice of the canonical Uniswap Continuous Clearing Auction (v2.1.0) surface that
///         Hokora touches. The protocol is used unmodified; this interface is never deployed.
interface ICCA {
    struct Bid {
        uint64 startBlock;
        uint24 startCumulativeMps;
        uint64 exitedBlock;
        uint256 maxPrice;
        address owner;
        uint256 amountQ96;
        uint256 tokensFilled;
    }

    struct Checkpoint {
        uint256 clearingPrice;
        uint256 currencyRaisedAtClearingPriceQ96X7;
        uint256 cumulativeMpsPerPrice;
        uint24 cumulativeMps;
        uint64 prev;
        uint64 next;
    }

    function submitBid(uint256 maxPriceQ96, uint128 amount, address owner, bytes calldata hookData)
        external
        payable
        returns (uint256 bidId);

    function exitBid(uint256 bidId) external;
    function exitPartiallyFilledBid(uint256 bidId, uint64 lastFullyFilledCheckpointBlock, uint64 outbidBlock) external;
    function claimTokens(uint256 bidId) external;
    function checkpoint() external returns (ICCA.Checkpoint memory);

    function bids(uint256 bidId) external view returns (Bid memory);
    function isGraduated() external view returns (bool);
    function clearingPrice() external view returns (uint256);
    function token() external view returns (address);
    function currency() external view returns (address);
    function claimBlock() external view returns (uint64);
    function endBlock() external view returns (uint64);
    function startBlock() external view returns (uint64);
    function totalSupply() external view returns (uint128);
}

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
}
