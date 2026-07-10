"use strict";

/* =========================================================
   NC WHALE OWNER DASHBOARD
   owner.js
   ethers.js v5.7.2
========================================================= */

let ethereumProvider = null;
let provider = null;
let signer = null;
let account = "";

let usdtContract = null;
let ncContract = null;
let packageContract = null;
let stakingContract = null;
let coreContract = null;

let isOwnerWallet = false;
let loadedPackages = [];
let selectedPackageId = 0;


/* =========================================================
   HELPERS
========================================================= */

function byId(id) {
  return document.getElementById(id);
}

function zeroAddress() {
  return ethers.constants.AddressZero;
}

function isAddress(value) {
  try {
    return ethers.utils.isAddress(value);
  } catch (error) {
    return false;
  }
}

function shortAddress(address) {
  if (!address || address.length < 12) {
    return address || "-";
  }

  return address.slice(0, 6) + "..." + address.slice(-4);
}

function setStatus(message, type) {
  const box = byId("statusBox");

  if (!box) {
    return;
  }

  box.className = "status-box " + (type || "info");
  box.textContent = message;
}

function getErrorMessage(error) {
  console.error(error);

  if (error && error.reason) {
    return error.reason;
  }

  if (error && error.error && error.error.message) {
    return error.error.message;
  }

  if (error && error.data && error.data.message) {
    return error.data.message;
  }

  if (error && error.message) {
    return error.message;
  }

  return "Unknown error";
}

function formatUnits(value, decimals, digits) {
  try {
    const text = ethers.utils.formatUnits(value, decimals);
    const numberValue = Number(text);

    return numberValue.toLocaleString(undefined, {
      maximumFractionDigits: digits
    });
  } catch (error) {
    return "0";
  }
}

function formatUSDT(value) {
  return formatUnits(value, CONFIG.USDT_DECIMALS, 4) + " USDT";
}

function formatNC(value) {
  return formatUnits(value, CONFIG.NC_DECIMALS, 4) + " NC";
}

function formatBps(value) {
  return (Number(value) / 100).toFixed(2) + "%";
}

function parseTokenAmount(value, decimals) {
  const text = String(value || "").trim();

  if (!text || Number(text) < 0) {
    throw new Error("Invalid token amount.");
  }

  return ethers.utils.parseUnits(text, decimals);
}

function percentToBps(value) {
  const numberValue = Number(value);

  if (
    !Number.isFinite(numberValue) ||
    numberValue < 0
  ) {
    throw new Error("Invalid percentage.");
  }

  return Math.round(numberValue * 100);
}

function bpsToPercent(value) {
  return Number(value) / 100;
}

function lockToSeconds(value, unit) {
  const numberValue = Number(value);

  if (
    !Number.isFinite(numberValue) ||
    numberValue <= 0
  ) {
    throw new Error("Lock time must be greater than zero.");
  }

  const wholeValue = Math.floor(numberValue);

  if (unit === "seconds") {
    return wholeValue;
  }

  if (unit === "minutes") {
    return wholeValue * 60;
  }

  if (unit === "hours") {
    return wholeValue * 3600;
  }

  if (unit === "days") {
    return wholeValue * 86400;
  }

  throw new Error("Invalid lock unit.");
}

function secondsToBestUnit(seconds) {
  const total = Number(seconds);

  if (total > 0 && total % 86400 === 0) {
    return {
      value: total / 86400,
      unit: "days"
    };
  }

  if (total > 0 && total % 3600 === 0) {
    return {
      value: total / 3600,
      unit: "hours"
    };
  }

  if (total > 0 && total % 60 === 0) {
    return {
      value: total / 60,
      unit: "minutes"
    };
  }

  return {
    value: total,
    unit: "seconds"
  };
}

function formatDuration(seconds) {
  const result = secondsToBestUnit(seconds);
  const value = result.value;
  const unit = result.unit;

  return value + " " + unit;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}


/* =========================================================
   TRANSACTION MODAL
========================================================= */

function openModal(title, message) {
  const modal = byId("transactionModal");

  if (!modal) {
    return;
  }

  byId("modalTitle").textContent =
    title || "Processing Transaction";

  byId("modalMessage").textContent =
    message || "Confirm the transaction in your wallet.";

  byId("modalSpinner").classList.remove("hidden");
  byId("closeModalBtn").classList.add("hidden");

  modal.classList.remove("hidden");
}

function showModalResult(title, message) {
  const modal = byId("transactionModal");

  if (!modal) {
    return;
  }

  byId("modalTitle").textContent = title;
  byId("modalMessage").textContent = message;

  byId("modalSpinner").classList.add("hidden");
  byId("closeModalBtn").classList.remove("hidden");

  modal.classList.remove("hidden");
}

function closeModal() {
  byId("transactionModal").classList.add("hidden");
}

async function waitForTransaction(tx, waitingMessage) {
  if (waitingMessage) {
    byId("modalMessage").textContent = waitingMessage;
  }

  return await tx.wait();
}


/* =========================================================
   WALLET PROVIDER
========================================================= */

function getWalletProvider() {
  if (!window.ethereum) {
    return null;
  }

  const providers = window.ethereum.providers;

  if (
    Array.isArray(providers) &&
    providers.length > 0
  ) {
    const metamask = providers.find(function (item) {
      return item.isMetaMask;
    });

    if (metamask) {
      return metamask;
    }

    const bitget = providers.find(function (item) {
      return item.isBitKeep || item.isBitget;
    });

    if (bitget) {
      return bitget;
    }

    return providers[0];
  }

  return window.ethereum;
}

async function ensureBSC() {
  const chainId = await ethereumProvider.request({
    method: "eth_chainId"
  });

  if (
    String(chainId).toLowerCase() ===
    String(CONFIG.CHAIN_ID_HEX).toLowerCase()
  ) {
    return;
  }

  try {
    await ethereumProvider.request({
      method: "wallet_switchEthereumChain",
      params: [
        {
          chainId: CONFIG.CHAIN_ID_HEX
        }
      ]
    });
  } catch (error) {
    if (Number(error.code) !== 4902) {
      throw error;
    }

    await ethereumProvider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: CONFIG.CHAIN_ID_HEX,
          chainName: CONFIG.NETWORK_NAME,
          nativeCurrency: {
            name: "BNB",
            symbol: "BNB",
            decimals: 18
          },
          rpcUrls: CONFIG.RPC_URLS,
          blockExplorerUrls: [
            CONFIG.BLOCK_EXPLORER_URL
          ]
        }
      ]
    });
  }
}


/* =========================================================
   CONTRACTS
========================================================= */

function createContracts() {
  const ABI = window.NC_WHALE_ABI;

  if (!ABI) {
    throw new Error(
      "ABI not loaded. Check that abi.js is in the same folder."
    );
  }

  usdtContract = new ethers.Contract(
    CONFIG.USDT_ADDRESS,
    ABI.ERC20,
    signer
  );

  ncContract = new ethers.Contract(
    CONFIG.NC_ADDRESS,
    ABI.ERC20,
    signer
  );

  packageContract = new ethers.Contract(
    CONFIG.PACKAGE_ADDRESS,
    ABI.PACKAGE,
    signer
  );

  stakingContract = new ethers.Contract(
    CONFIG.STAKING_ADDRESS,
    ABI.STAKING,
    signer
  );

  coreContract = new ethers.Contract(
    CONFIG.CORE_ADDRESS,
    ABI.CORE,
    signer
  );
}


/* =========================================================
   CONNECT OWNER
========================================================= */

async function connectOwner() {
  try {
    ethereumProvider = getWalletProvider();

    if (!ethereumProvider) {
      throw new Error(
        "MetaMask or Bitget Wallet was not found."
      );
    }

    setStatus("Connecting owner wallet...", "info");

    await ensureBSC();

    provider = new ethers.providers.Web3Provider(
      ethereumProvider,
      "any"
    );

    await provider.send("eth_requestAccounts", []);

    signer = provider.getSigner();
    account = await signer.getAddress();

    createContracts();

    byId("walletAddressBtn").textContent =
      shortAddress(account);

    byId("connectBtn").textContent =
      "Connected";

    byId("connectedWalletText").textContent =
      account;

    await verifyOwner();

    await loadAllOwnerData();

  } catch (error) {
    isOwnerWallet = false;
    setOwnerButtons(false);

    setStatus(
      "Connect failed: " + getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   OWNER VERIFICATION
========================================================= */

async function verifyOwner() {
  const values = await Promise.all([
    packageContract.owner(),
    stakingContract.owner(),
    coreContract.owner(),
    coreContract.ownerWallet()
  ]);

  const packageOwner = values[0];
  const stakingOwner = values[1];
  const coreOwner = values[2];
  const ownerWallet = values[3];

  byId("packageOwnerText").textContent =
    packageOwner;

  byId("stakingOwnerText").textContent =
    stakingOwner;

  byId("coreOwnerText").textContent =
    coreOwner;

  byId("ownerWalletText").textContent =
    ownerWallet;

  const connectedLower = account.toLowerCase();

  isOwnerWallet =
    packageOwner.toLowerCase() === connectedLower &&
    stakingOwner.toLowerCase() === connectedLower &&
    coreOwner.toLowerCase() === connectedLower;

  const badge = byId("ownerStatusBadge");

  if (isOwnerWallet) {
    badge.textContent = "Owner Verified";
    badge.className = "network-badge owner-ok";

    byId("systemStatusText").textContent =
      "Owner access enabled";

    setOwnerButtons(true);

    setStatus(
      "Owner wallet verified successfully.",
      "success"
    );
  } else {
    badge.textContent = "Not Full Owner";
    badge.className = "network-badge owner-error";

    byId("systemStatusText").textContent =
      "Read only";

    setOwnerButtons(false);

    setStatus(
      "Connected wallet is not the owner of all three contracts.",
      "warning"
    );
  }
}

function setOwnerButtons(enabled) {
  const buttonIds = [
    "createPackageBtn",
    "updatePackageBtn",
    "activatePackageBtn",
    "deactivatePackageBtn",
    "setPackageLimitsBtn",
    "setReferralBtn",
    "setOwnerWalletBtn",
    "setDefaultSponsorBtn",
    "pauseBuyBtn",
    "resumeBuyBtn",
    "pauseClaimBtn",
    "resumeClaimBtn",
    "withdrawSurplusBtn",
    "emergencyWithdrawBtn"
  ];

  buttonIds.forEach(function (id) {
    const button = byId(id);

    if (button) {
      button.disabled = !enabled;
    }
  });

  if (!selectedPackageId) {
    byId("updatePackageBtn").disabled = true;
    byId("activatePackageBtn").disabled = true;
    byId("deactivatePackageBtn").disabled = true;
  }
}


/* =========================================================
   LOAD OWNER DATA
========================================================= */

async function loadAllOwnerData() {
  if (!account || !packageContract) {
    return;
  }

  try {
    await Promise.all([
      loadSystemOverview(),
      loadSettings(),
      loadPackages()
    ]);

    updateCreatePreview();

    setStatus(
      isOwnerWallet
        ? "Owner dashboard refreshed."
        : "Dashboard loaded in read-only mode.",
      isOwnerWallet ? "success" : "warning"
    );

  } catch (error) {
    setStatus(
      "Load failed: " + getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   SYSTEM OVERVIEW
========================================================= */

async function loadSystemOverview() {
  const values = await Promise.all([
    packageContract.packageCount(),
    coreContract.totalSalesUSDT(),
    coreContract.totalPurchases(),
    coreContract.totalUniqueBuyers(),
    coreContract.totalReferralPaidUSDT(),
    coreContract.totalOwnerReceivedUSDT(),
    ncContract.balanceOf(CONFIG.STAKING_ADDRESS),
    stakingContract.reservedNC(),
    stakingContract.surplusNC()
  ]);

  byId("packageCountText").textContent =
    values[0].toString();

  byId("totalSalesText").textContent =
    formatUSDT(values[1]);

  byId("totalPurchasesText").textContent =
    values[2].toString();

  byId("uniqueBuyersText").textContent =
    values[3].toString();

  byId("referralPaidText").textContent =
    formatUSDT(values[4]);

  byId("ownerReceivedText").textContent =
    formatUSDT(values[5]);

  byId("stakingNcBalanceText").textContent =
    formatNC(values[6]);

  byId("reservedNcText").textContent =
    formatNC(values[7]);

  byId("surplusNcText").textContent =
    formatNC(values[8]);
}


/* =========================================================
   SETTINGS
========================================================= */

async function loadSettings() {
  const values = await Promise.all([
    packageContract.minPackagePriceUSDT(),
    packageContract.maxDailyRewardBps(),
    coreContract.referralBps(),
    coreContract.defaultSponsor(),
    coreContract.ownerWallet(),
    coreContract.buyPaused(),
    stakingContract.claimPaused()
  ]);

  byId("currentMinPriceText").textContent =
    formatUSDT(values[0]);

  byId("currentMaxDailyText").textContent =
    formatBps(values[1]);

  byId("currentReferralText").textContent =
    formatBps(values[2]);

  byId("defaultSponsorText").textContent =
    values[3];

  byId("currentOwnerWalletText").textContent =
    values[4];

  byId("buyPauseStatus").textContent =
    values[5] ? "Paused" : "Active";

  byId("claimPauseStatus").textContent =
    values[6] ? "Paused" : "Active";

  byId("newMinPrice").value =
    formatUnits(values[0], CONFIG.USDT_DECIMALS, 8);

  byId("newMaxDailyPercent").value =
    bpsToPercent(values[1]);

  byId("newReferralPercent").value =
    bpsToPercent(values[2]);

  byId("newOwnerWallet").value =
    values[4];

  byId("newDefaultSponsor").value =
    values[3];

  if (!byId("surplusWithdrawTo").value) {
    byId("surplusWithdrawTo").value =
      values[4];
  }

  if (!byId("emergencyTo").value) {
    byId("emergencyTo").value =
      values[4];
  }
}


/* =========================================================
   CREATE PREVIEW
========================================================= */

function updateCreatePreview() {
  try {
    const priceText =
      byId("createPrice").value || "0";

    const principalText =
      byId("createPrincipal").value || "0";

    const rewardPercent =
      byId("createDailyPercent").value || "0";

    const lockValue =
      byId("createLockValue").value || "0";

    const lockUnit =
      byId("createLockUnit").value;

    let priceUnits = "0";
    let principalUnits = "0";
    let rewardBps = "0";
    let lockSeconds = "0";

    try {
      priceUnits = ethers.utils
        .parseUnits(priceText, CONFIG.USDT_DECIMALS)
        .toString();
    } catch (error) {
      priceUnits = "Invalid";
    }

    try {
      principalUnits = ethers.utils
        .parseUnits(principalText, CONFIG.NC_DECIMALS)
        .toString();
    } catch (error) {
      principalUnits = "Invalid";
    }

    try {
      rewardBps = String(
        percentToBps(rewardPercent)
      );
    } catch (error) {
      rewardBps = "Invalid";
    }

    try {
      lockSeconds = String(
        lockToSeconds(lockValue, lockUnit)
      );
    } catch (error) {
      lockSeconds = "Invalid";
    }

    byId("createPriceUnits").textContent =
      priceUnits;

    byId("createPrincipalUnits").textContent =
      principalUnits;

    byId("createRewardBps").textContent =
      rewardBps;

    byId("createLockSeconds").textContent =
      lockSeconds;

  } catch (error) {
    console.error(error);
  }
}


/* =========================================================
   CREATE PACKAGE
========================================================= */

async function createPackage() {
  try {
    requireOwner();

    const name =
      byId("createName").value.trim();

    const price =
      parseTokenAmount(
        byId("createPrice").value,
        CONFIG.USDT_DECIMALS
      );

    const principal =
      parseTokenAmount(
        byId("createPrincipal").value,
        CONFIG.NC_DECIMALS
      );

    const rewardBps =
      percentToBps(
        byId("createDailyPercent").value
      );

    const lockSeconds =
      lockToSeconds(
        byId("createLockValue").value,
        byId("createLockUnit").value
      );

    const active =
      byId("createActive").value === "true";

    if (!name) {
      throw new Error("Package name is required.");
    }

    openModal(
      "Create Package",
      "Confirm package creation in your wallet."
    );

    const tx = await packageContract.createPackage(
      name,
      price,
      principal,
      rewardBps,
      lockSeconds,
      active
    );

    const receipt = await waitForTransaction(
      tx,
      "Creating package. Waiting for confirmation..."
    );

    showModalResult(
      "Package Created",
      "Transaction: " + receipt.transactionHash
    );

    clearCreateForm();

    await loadAllOwnerData();

  } catch (error) {
    showModalResult(
      "Create Package Failed",
      getErrorMessage(error)
    );

    setStatus(
      "Create package failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}

function clearCreateForm() {
  byId("createName").value = "";
  byId("createPrice").value = "";
  byId("createPrincipal").value = "";
  byId("createDailyPercent").value = "";
  byId("createLockValue").value = "";
  byId("createLockUnit").value = "minutes";
  byId("createActive").value = "true";

  updateCreatePreview();
}


/* =========================================================
   LOAD PACKAGES
========================================================= */

async function loadPackages() {
  const list = byId("ownerPackageList");

  const countRaw =
    await packageContract.packageCount();

  const count = Math.min(
    Number(countRaw),
    CONFIG.MAX_PACKAGE_SCAN
  );

  loadedPackages = [];
  list.innerHTML = "";

  if (count === 0) {
    list.innerHTML =
      '<div class="loading-card">' +
      "No package has been created yet." +
      "</div>";

    return;
  }

  for (
    let packageId = 1;
    packageId <= count;
    packageId++
  ) {
    try {
      const values = await Promise.all([
        packageContract.getPackage(packageId),
        packageContract.packageRewardNC(packageId),
        packageContract.packageTotalNC(packageId)
      ]);

      const data = values[0];

      const item = {
        id: packageId,
        name: data[0],
        priceUSDT: data[1],
        principalNC: data[2],
        dailyRewardBps: data[3],
        lockSeconds: Number(data[4]),
        active: data[5],
        rewardNC: values[1],
        totalNC: values[2][2]
      };

      loadedPackages.push(item);
      list.appendChild(createOwnerPackageCard(item));

    } catch (error) {
      console.error(
        "Package load failed:",
        packageId,
        error
      );
    }
  }
}


/* =========================================================
   PACKAGE CARD
========================================================= */

function createOwnerPackageCard(item) {
  const card = document.createElement("article");

  card.className =
    "owner-package-card " +
    (item.active ? "active" : "inactive");

  card.innerHTML =
    '<div class="package-top">' +
      "<div>" +
        "<h3>" +
          escapeHtml(item.name) +
        "</h3>" +
        '<span class="package-id">Package #' +
          item.id +
        "</span>" +
      "</div>" +
      '<span class="package-status ' +
        (item.active ? "active" : "inactive") +
      '">' +
        (item.active ? "ACTIVE" : "INACTIVE") +
      "</span>" +
    "</div>" +

    '<div class="package-details">' +

      '<div class="package-detail-row">' +
        "<span>Price</span>" +
        "<strong>" +
          formatUSDT(item.priceUSDT) +
        "</strong>" +
      "</div>" +

      '<div class="package-detail-row">' +
        "<span>Principal</span>" +
        "<strong>" +
          formatNC(item.principalNC) +
        "</strong>" +
      "</div>" +

      '<div class="package-detail-row">' +
        "<span>Daily Reward</span>" +
        "<strong>" +
          formatBps(item.dailyRewardBps) +
        "</strong>" +
      "</div>" +

      '<div class="package-detail-row">' +
        "<span>Lock</span>" +
        "<strong>" +
          formatDuration(item.lockSeconds) +
        "</strong>" +
      "</div>" +

      '<div class="package-detail-row">' +
        "<span>Total Reward</span>" +
        "<strong>" +
          formatNC(item.rewardNC) +
        "</strong>" +
      "</div>" +

      '<div class="package-detail-row">' +
        "<span>Total at Maturity</span>" +
        "<strong>" +
          formatNC(item.totalNC) +
        "</strong>" +
      "</div>" +

    "</div>" +

    '<button class="btn btn-cyan package-edit-btn" ' +
      'type="button">' +
      "Edit Package" +
    "</button>";

  const button = card.querySelector("button");

  button.addEventListener("click", function () {
    selectPackageForUpdate(item.id);
  });

  return card;
}


/* =========================================================
   SELECT PACKAGE FOR UPDATE
========================================================= */

function selectPackageForUpdate(packageId) {
  const item = loadedPackages.find(function (entry) {
    return entry.id === Number(packageId);
  });

  if (!item) {
    return;
  }

  selectedPackageId = item.id;

  const lockData =
    secondsToBestUnit(item.lockSeconds);

  byId("updatePackageId").value =
    String(item.id);

  byId("updateName").value =
    item.name;

  byId("updatePrice").value =
    ethers.utils.formatUnits(
      item.priceUSDT,
      CONFIG.USDT_DECIMALS
    );

  byId("updatePrincipal").value =
    ethers.utils.formatUnits(
      item.principalNC,
      CONFIG.NC_DECIMALS
    );

  byId("updateDailyPercent").value =
    bpsToPercent(item.dailyRewardBps);

  byId("updateLockValue").value =
    String(lockData.value);

  byId("updateLockUnit").value =
    lockData.unit;

  byId("updateActive").value =
    item.active ? "true" : "false";

  if (isOwnerWallet) {
    byId("updatePackageBtn").disabled = false;
    byId("activatePackageBtn").disabled = false;
    byId("deactivatePackageBtn").disabled = false;
  }

  setStatus(
    "Selected package #" + item.id + " for editing.",
    "info"
  );

  byId("updatePackageId").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}


/* =========================================================
   UPDATE PACKAGE
========================================================= */

async function updatePackage() {
  try {
    requireOwner();

    if (!selectedPackageId) {
      throw new Error("Select a package first.");
    }

    const name =
      byId("updateName").value.trim();

    const price =
      parseTokenAmount(
        byId("updatePrice").value,
        CONFIG.USDT_DECIMALS
      );

    const principal =
      parseTokenAmount(
        byId("updatePrincipal").value,
        CONFIG.NC_DECIMALS
      );

    const rewardBps =
      percentToBps(
        byId("updateDailyPercent").value
      );

    const lockSeconds =
      lockToSeconds(
        byId("updateLockValue").value,
        byId("updateLockUnit").value
      );

    const active =
      byId("updateActive").value === "true";

    if (!name) {
      throw new Error("Package name is required.");
    }

    openModal(
      "Update Package",
      "Confirm package update in your wallet."
    );

    const tx = await packageContract.updatePackage(
      selectedPackageId,
      name,
      price,
      principal,
      rewardBps,
      lockSeconds,
      active
    );

    const receipt = await waitForTransaction(
      tx,
      "Updating package. Waiting for confirmation..."
    );

    showModalResult(
      "Package Updated",
      "Transaction: " + receipt.transactionHash
    );

    await loadAllOwnerData();

  } catch (error) {
    showModalResult(
      "Update Package Failed",
      getErrorMessage(error)
    );
  }
}

async function setPackageActive(active) {
  try {
    requireOwner();

    if (!selectedPackageId) {
      throw new Error("Select a package first.");
    }

    openModal(
      active ? "Activate Package" : "Deactivate Package",
      "Confirm the transaction in your wallet."
    );

    const tx = await packageContract.setPackageActive(
      selectedPackageId,
      active
    );

    const receipt = await waitForTransaction(
      tx,
      "Updating package status..."
    );

    showModalResult(
      active ? "Package Activated" : "Package Deactivated",
      "Transaction: " + receipt.transactionHash
    );

    await loadAllOwnerData();

  } catch (error) {
    showModalResult(
      "Package Status Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   PACKAGE LIMITS
========================================================= */

async function updatePackageLimits() {
  try {
    requireOwner();

    const minPrice =
      parseTokenAmount(
        byId("newMinPrice").value,
        CONFIG.USDT_DECIMALS
      );

    const maxDailyBps =
      percentToBps(
        byId("newMaxDailyPercent").value
      );

    if (maxDailyBps > 10000) {
      throw new Error(
        "Maximum daily reward cannot exceed 100%."
      );
    }

    openModal(
      "Update Package Limits",
      "Confirm package limit changes."
    );

    const tx =
      await packageContract.setPackageLimits(
        minPrice,
        maxDailyBps
      );

    const receipt = await waitForTransaction(
      tx,
      "Updating package limits..."
    );

    showModalResult(
      "Package Limits Updated",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();

  } catch (error) {
    showModalResult(
      "Package Limits Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   REFERRAL AND OWNER SETTINGS
========================================================= */

async function updateReferral() {
  try {
    requireOwner();

    const referralBps =
      percentToBps(
        byId("newReferralPercent").value
      );

    if (referralBps > 5000) {
      throw new Error(
        "Referral cannot exceed 50%."
      );
    }

    openModal(
      "Update Referral",
      "Confirm referral percentage change."
    );

    const tx =
      await coreContract.setReferralBps(
        referralBps
      );

    const receipt = await waitForTransaction(
      tx,
      "Updating referral percentage..."
    );

    showModalResult(
      "Referral Updated",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();

  } catch (error) {
    showModalResult(
      "Referral Update Failed",
      getErrorMessage(error)
    );
  }
}

async function updateOwnerWallet() {
  try {
    requireOwner();

    const address =
      byId("newOwnerWallet").value.trim();

    if (!isAddress(address)) {
      throw new Error("Invalid owner wallet address.");
    }

    openModal(
      "Update Owner Wallet",
      "Future USDT owner payments will go to the new wallet."
    );

    const tx =
      await coreContract.setOwnerWallet(address);

    const receipt = await waitForTransaction(
      tx,
      "Updating owner wallet..."
    );

    showModalResult(
      "Owner Wallet Updated",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();
    await verifyOwner();

  } catch (error) {
    showModalResult(
      "Owner Wallet Update Failed",
      getErrorMessage(error)
    );
  }
}

async function updateDefaultSponsor() {
  try {
    requireOwner();

    const address =
      byId("newDefaultSponsor").value.trim();

    if (!isAddress(address)) {
      throw new Error(
        "Invalid default sponsor address."
      );
    }

    openModal(
      "Update Default Sponsor",
      "Confirm default sponsor change."
    );

    const tx =
      await coreContract.setDefaultSponsor(address);

    const receipt = await waitForTransaction(
      tx,
      "Updating default sponsor..."
    );

    showModalResult(
      "Default Sponsor Updated",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();

  } catch (error) {
    showModalResult(
      "Default Sponsor Update Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   PAUSE CONTROLS
========================================================= */

async function setBuyPaused(paused) {
  try {
    requireOwner();

    openModal(
      paused ? "Pause Buying" : "Resume Buying",
      "Confirm buy status change."
    );

    const tx =
      await coreContract.setBuyPaused(paused);

    const receipt = await waitForTransaction(
      tx,
      "Updating buy status..."
    );

    showModalResult(
      paused ? "Buying Paused" : "Buying Resumed",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();

  } catch (error) {
    showModalResult(
      "Buy Status Failed",
      getErrorMessage(error)
    );
  }
}

async function setClaimPaused(paused) {
  try {
    requireOwner();

    openModal(
      paused ? "Pause Claiming" : "Resume Claiming",
      "Confirm claim status change."
    );

    const tx =
      await stakingContract.setClaimPaused(paused);

    const receipt = await waitForTransaction(
      tx,
      "Updating claim status..."
    );

    showModalResult(
      paused ? "Claiming Paused" : "Claiming Resumed",
      "Transaction: " + receipt.transactionHash
    );

    await loadSettings();

  } catch (error) {
    showModalResult(
      "Claim Status Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   WITHDRAW SURPLUS NC
========================================================= */

async function withdrawSurplusNC() {
  try {
    requireOwner();

    const to =
      byId("surplusWithdrawTo").value.trim();

    const amount =
      parseTokenAmount(
        byId("surplusWithdrawAmount").value,
        CONFIG.NC_DECIMALS
      );

    if (!isAddress(to)) {
      throw new Error(
        "Invalid destination address."
      );
    }

    const surplus =
      await stakingContract.surplusNC();

    if (amount.gt(surplus)) {
      throw new Error(
        "Amount exceeds available surplus NC."
      );
    }

    openModal(
      "Withdraw Surplus NC",
      "Confirm surplus NC withdrawal."
    );

    const tx =
      await stakingContract.withdrawSurplusNC(
        to,
        amount
      );

    const receipt = await waitForTransaction(
      tx,
      "Withdrawing surplus NC..."
    );

    showModalResult(
      "Surplus Withdrawn",
      "Transaction: " + receipt.transactionHash
    );

    await loadSystemOverview();

  } catch (error) {
    showModalResult(
      "Surplus Withdrawal Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   EMERGENCY WITHDRAW
========================================================= */

async function emergencyWithdraw() {
  try {
    requireOwner();

    const source =
      byId("emergencyContract").value;

    const token =
      byId("emergencyToken").value.trim();

    const to =
      byId("emergencyTo").value.trim();

    const decimals =
      Number(byId("emergencyDecimals").value);

    const confirmText =
      byId("emergencyConfirm").value.trim();

    if (confirmText !== "CONFIRM") {
      throw new Error(
        "Type CONFIRM before emergency withdrawal."
      );
    }

    if (!isAddress(token)) {
      throw new Error("Invalid token address.");
    }

    if (!isAddress(to)) {
      throw new Error(
        "Invalid destination address."
      );
    }

    if (
      !Number.isInteger(decimals) ||
      decimals < 0 ||
      decimals > 36
    ) {
      throw new Error("Invalid token decimals.");
    }

    const amount =
      parseTokenAmount(
        byId("emergencyAmount").value,
        decimals
      );

    let contractToUse = null;

    if (source === "staking") {
      contractToUse = stakingContract;
    } else if (source === "core") {
      contractToUse = coreContract;
    } else {
      throw new Error(
        "Invalid source contract."
      );
    }

    openModal(
      "Emergency Withdraw",
      "Warning: this may remove funds reserved for members."
    );

    const tx =
      await contractToUse.emergencyWithdrawToken(
        token,
        to,
        amount
      );

    const receipt = await waitForTransaction(
      tx,
      "Emergency withdrawal submitted..."
    );

    showModalResult(
      "Emergency Withdrawal Complete",
      "Transaction: " + receipt.transactionHash
    );

    byId("emergencyConfirm").value = "";

    await loadSystemOverview();

  } catch (error) {
    showModalResult(
      "Emergency Withdrawal Failed",
      getErrorMessage(error)
    );
  }
}


/* =========================================================
   OWNER REQUIREMENT
========================================================= */

function requireOwner() {
  if (!account) {
    throw new Error(
      "Connect the owner wallet first."
    );
  }

  if (!isOwnerWallet) {
    throw new Error(
      "Connected wallet is not owner of all contracts."
    );
  }
}


/* =========================================================
   CONTRACT ADDRESSES
========================================================= */

function showContractAddresses() {
  byId("packageAddressText").textContent =
    CONFIG.PACKAGE_ADDRESS;

  byId("stakingAddressText").textContent =
    CONFIG.STAKING_ADDRESS;

  byId("coreAddressText").textContent =
    CONFIG.CORE_ADDRESS;

  byId("usdtAddressText").textContent =
    CONFIG.USDT_ADDRESS;

  byId("ncAddressText").textContent =
    CONFIG.NC_ADDRESS;

  byId("emergencyToken").value =
    CONFIG.NC_ADDRESS;
}


/* =========================================================
   EVENTS
========================================================= */

function bindEvents() {
  byId("connectBtn").addEventListener(
    "click",
    connectOwner
  );

  byId("refreshBtn").addEventListener(
    "click",
    loadAllOwnerData
  );

  byId("reloadPackagesBtn").addEventListener(
    "click",
    loadPackages
  );

  byId("closeModalBtn").addEventListener(
    "click",
    closeModal
  );

  byId("createPackageBtn").addEventListener(
    "click",
    createPackage
  );

  byId("updatePackageBtn").addEventListener(
    "click",
    updatePackage
  );

  byId("activatePackageBtn").addEventListener(
    "click",
    function () {
      setPackageActive(true);
    }
  );

  byId("deactivatePackageBtn").addEventListener(
    "click",
    function () {
      setPackageActive(false);
    }
  );

  byId("setPackageLimitsBtn").addEventListener(
    "click",
    updatePackageLimits
  );

  byId("setReferralBtn").addEventListener(
    "click",
    updateReferral
  );

  byId("setOwnerWalletBtn").addEventListener(
    "click",
    updateOwnerWallet
  );

  byId("setDefaultSponsorBtn").addEventListener(
    "click",
    updateDefaultSponsor
  );

  byId("pauseBuyBtn").addEventListener(
    "click",
    function () {
      setBuyPaused(true);
    }
  );

  byId("resumeBuyBtn").addEventListener(
    "click",
    function () {
      setBuyPaused(false);
    }
  );

  byId("pauseClaimBtn").addEventListener(
    "click",
    function () {
      setClaimPaused(true);
    }
  );

  byId("resumeClaimBtn").addEventListener(
    "click",
    function () {
      setClaimPaused(false);
    }
  );

  byId("withdrawSurplusBtn").addEventListener(
    "click",
    withdrawSurplusNC
  );

  byId("emergencyWithdrawBtn").addEventListener(
    "click",
    emergencyWithdraw
  );

  const previewInputs = [
    "createPrice",
    "createPrincipal",
    "createDailyPercent",
    "createLockValue",
    "createLockUnit"
  ];

  previewInputs.forEach(function (id) {
    const input = byId(id);

    input.addEventListener(
      "input",
      updateCreatePreview
    );

    input.addEventListener(
      "change",
      updateCreatePreview
    );
  });

  byId("emergencyContract").addEventListener(
    "change",
    function () {
      if (
        byId("emergencyContract").value === "staking"
      ) {
        byId("emergencyToken").value =
          CONFIG.NC_ADDRESS;
      } else {
        byId("emergencyToken").value =
          CONFIG.USDT_ADDRESS;
      }
    }
  );
}


/* =========================================================
   WALLET EVENTS
========================================================= */

function bindWalletEvents() {
  const wallet = getWalletProvider();

  if (!wallet || !wallet.on) {
    return;
  }

  wallet.on("accountsChanged", function () {
    window.location.reload();
  });

  wallet.on("chainChanged", function () {
    window.location.reload();
  });
}


/* =========================================================
   INITIALIZE
========================================================= */

function initializePage() {
  try {
    bindEvents();
    bindWalletEvents();
    showContractAddresses();
    updateCreatePreview();
    setOwnerButtons(false);

    setStatus(
      "Connect the owner wallet to manage the NC Whale system.",
      "info"
    );

  } catch (error) {
    setStatus(
      "Initialization failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}

document.addEventListener(
  "DOMContentLoaded",
  initializePage
);
