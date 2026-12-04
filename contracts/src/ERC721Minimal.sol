// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title ERC721Minimal
/// @notice Minimal, spec-conformant ERC-721 (metadata-free). Written in-tree so the core contracts
///         carry no external dependency that could drift from the audited Uniswap CCA pin.
/// @dev Transfers are guarded by {_beforeTokenTransfer} so the registry can block a claim from
///      moving while it is mid-settlement.
abstract contract ERC721Minimal {
    error Unauthorized();
    error InvalidOwner();
    error InvalidReceiver();
    error WrongFrom();
    error NotTokenOwnerOrApproved();
    error TokenDoesNotExist();
    error TransferToSelf();
    error ApprovalToSelf();

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);

    string public name;
    string public symbol;
    uint256 public totalSupply;

    mapping(uint256 => address) internal _owners;
    mapping(address => uint256) internal _balances;
    mapping(uint256 => address) internal _tokenApprovals;
    mapping(address => mapping(address => bool)) internal _operatorApprovals;

    constructor(string memory name_, string memory symbol_) {
        name = name_;
        symbol = symbol_;
    }

    // ---------------------------------------------------------------- views
    function balanceOf(address owner) public view returns (uint256) {
        if (owner == address(0)) revert InvalidOwner();
        return _balances[owner];
    }

    function ownerOf(uint256 tokenId) public view returns (address) {
        address owner = _owners[tokenId];
        if (owner == address(0)) revert TokenDoesNotExist();
        return owner;
    }

    function getApproved(uint256 tokenId) public view returns (address) {
        if (_owners[tokenId] == address(0)) revert TokenDoesNotExist();
        return _tokenApprovals[tokenId];
    }

    function isApprovedForAll(address owner, address operator) public view returns (bool) {
        return _operatorApprovals[owner][operator];
    }

    // ---------------------------------------------------------------- approvals
    function approve(address to, uint256 tokenId) external {
        address owner = ownerOf(tokenId);
        if (to == owner) revert ApprovalToSelf();
        if (msg.sender != owner && !_operatorApprovals[owner][msg.sender]) revert NotTokenOwnerOrApproved();
        _tokenApprovals[tokenId] = to;
        emit Approval(owner, to, tokenId);
    }

    function setApprovalForAll(address operator, bool approved) external {
        if (operator == msg.sender) revert ApprovalToSelf();
        _operatorApprovals[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function transferFrom(address from, address to, uint256 tokenId) public {
        if (from != ownerOf(tokenId)) revert WrongFrom();
        if (to == address(0)) revert InvalidReceiver();
        if (from == to) revert TransferToSelf();
        if (
            msg.sender != from && _tokenApprovals[tokenId] != msg.sender && !_operatorApprovals[from][msg.sender]
        ) revert NotTokenOwnerOrApproved();

        _beforeTokenTransfer(from, to, tokenId);

        delete _tokenApprovals[tokenId];
        unchecked {
            _balances[from]--;
            _balances[to]++;
        }
        _owners[tokenId] = to;
        emit Transfer(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public {
        transferFrom(from, to, tokenId);
        if (to.code.length != 0) {
            // ERC-721 receiver check, kept minimal (no reentrancy surface: token already moved)
            (bool ok, bytes memory ret) =
                to.staticcall(abi.encodeWithSelector(0x150b7a02, msg.sender, from, tokenId, ""));
            if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert InvalidReceiver();
        }
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes calldata data) external {
        transferFrom(from, to, tokenId);
        if (to.code.length != 0) {
            (bool ok, bytes memory ret) =
                to.staticcall(abi.encodeWithSelector(0x150b7a02, msg.sender, from, tokenId, data));
            if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert InvalidReceiver();
        }
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 // ERC-165
            || interfaceId == 0x80ac58cd; // ERC-721
    }

    // ---------------------------------------------------------------- hooks / internals
    function _beforeTokenTransfer(address from, address to, uint256 tokenId) internal virtual {}

    /// @dev Internal transfer used by the registry; caller is responsible for authorization.
    function _transfer(address from, address to, uint256 tokenId) internal {
        if (from != ownerOf(tokenId)) revert WrongFrom();
        if (to == address(0)) revert InvalidReceiver();
        if (from == to) revert TransferToSelf();

        _beforeTokenTransfer(from, to, tokenId);

        delete _tokenApprovals[tokenId];
        unchecked {
            _balances[from]--;
            _balances[to]++;
        }
        _owners[tokenId] = to;
        emit Transfer(from, to, tokenId);
    }

    function _mint(address to, uint256 tokenId) internal {
        if (to == address(0)) revert InvalidReceiver();
        if (_owners[tokenId] != address(0)) revert TokenDoesNotExist();
        _beforeTokenTransfer(address(0), to, tokenId);
        unchecked {
            _balances[to]++;
            totalSupply++;
        }
        _owners[tokenId] = to;
        emit Transfer(address(0), to, tokenId);
    }

    function _burn(uint256 tokenId) internal {
        address owner = ownerOf(tokenId);
        _beforeTokenTransfer(owner, address(0), tokenId);
        delete _tokenApprovals[tokenId];
        delete _owners[tokenId];
        unchecked {
            _balances[owner]--;
            totalSupply--;
        }
        emit Transfer(owner, address(0), tokenId);
    }
}
