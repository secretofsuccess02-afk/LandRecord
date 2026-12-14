// State variables
let currentPage = 1;
const limit = 50;
let totalPages = 1;
let allVillagesCache = [];

// DOM Elements
const yearFilter = document.getElementById('yearFilter');
const talukaFilter = document.getElementById('talukaFilter');
const villageFilter = document.getElementById('villageFilter');
const typeFilter = document.getElementById('typeFilter');

const searchBtn = document.getElementById('searchBtn');
const resetBtn = document.getElementById('resetBtn');
const exportBtn = document.getElementById('exportBtn');

const totalRecordsCard = document.getElementById('totalRecordsCard');
const totalTaxCard = document.getElementById('totalTaxCard');
const totalSaleCard = document.getElementById('totalSaleCard');

const recordsTableBody = document.getElementById('recordsTableBody');
const loader = document.getElementById('loader');
const showingInfo = document.getElementById('showingInfo');
const pageInfo = document.getElementById('pageInfo');
const queryTimeBadge = document.getElementById('queryTimeBadge');

const firstPageBtn = document.getElementById('firstPageBtn');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const lastPageBtn = document.getElementById('lastPageBtn');

// Indian Currency Formatting (₹ 1,23,456)
function formatCurrency(amount) {
  if (!amount && amount !== 0) return '-';
  return '₹ ' + Number(amount).toLocaleString('en-IN');
}

// Date Formatting (DD-MM-YYYY)
function formatDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// Current selected filters se query string banane ka helper
function getFilterQueryParams(includePagination = true) {
  const params = new URLSearchParams();
  if (yearFilter.value !== 'all') params.append('year', yearFilter.value);
  if (talukaFilter.value !== 'all') params.append('taluka', talukaFilter.value);
  if (villageFilter.value !== 'all') params.append('village', villageFilter.value);
  if (typeFilter.value !== 'all') params.append('record_type', typeFilter.value);

  if (includePagination) {
    params.append('page', currentPage);
    params.append('limit', limit);
  }
  return params.toString();
}

// 1. Dropdown Options Load karna
async function loadDropdownFilters() {
  try {
    const res = await fetch('/api/records/filters');
    const data = await res.json();

    if (!data.success) return;

    // Years populate karo
    data.years.forEach((yr) => {
      const opt = document.createElement('option');
      opt.value = yr;
      opt.textContent = yr;
      yearFilter.appendChild(opt);
    });

    // Talukas populate karo
    data.talukas.forEach((tal) => {
      const opt = document.createElement('option');
      opt.value = tal;
      opt.textContent = tal;
      talukaFilter.appendChild(opt);
    });

    // All Villages cache karo aur populate karo
    allVillagesCache = data.villages;
    populateVillagesDropdown(allVillagesCache);
  } catch (err) {
    console.error('Dropdown load karne me error:', err);
  }
}

function populateVillagesDropdown(villagesList) {
  villageFilter.innerHTML = '<option value="all">All Villages</option>';
  villagesList.forEach((vil) => {
    const opt = document.createElement('option');
    opt.value = vil;
    opt.textContent = vil;
    villageFilter.appendChild(opt);
  });
}

// Taluka change hone par us taluka ke villages load karo
talukaFilter.addEventListener('change', async () => {
  const selectedTaluka = talukaFilter.value;
  if (selectedTaluka === 'all') {
    populateVillagesDropdown(allVillagesCache);
    return;
  }

  try {
    const res = await fetch(`/api/records/filters?taluka=${encodeURIComponent(selectedTaluka)}`);
    const data = await res.json();
    if (data.success) {
      populateVillagesDropdown(data.villages);
    }
  } catch (err) {
    console.error('Taluka villages fetch error:', err);
  }
});

// 2. Summary Cards Update karna (Aggregation API se)
async function loadSummary() {
  const query = getFilterQueryParams(false);
  try {
    const res = await fetch(`/api/records/summary?${query}`);
    const data = await res.json();

    if (data.success && data.summary) {
      totalRecordsCard.textContent = Number(data.summary.totalRecords).toLocaleString('en-IN');
      totalTaxCard.textContent = formatCurrency(data.summary.totalTaxAmount);
      totalSaleCard.textContent = formatCurrency(data.summary.totalSaleValue);
    }
  } catch (err) {
    console.error('Summary fetch error:', err);
  }
}

// 3. Table Records Load karna (Paginated API se)
async function loadRecords() {
  loader.classList.remove('hidden');
  const startTime = performance.now();
  const query = getFilterQueryParams(true);

  try {
    const res = await fetch(`/api/records?${query}`);
    const data = await res.json();

    const elapsedMs = Math.round(performance.now() - startTime);
    queryTimeBadge.textContent = `⚡ Loaded in ${elapsedMs} ms`;

    if (!data.success) {
      recordsTableBody.innerHTML = `<tr><td colspan="14" class="empty-msg">Error: ${data.message}</td></tr>`;
      return;
    }

    totalPages = Math.max(1, data.totalPages);
    renderTable(data.data, data.page, data.limit);
    updatePaginationControls(data.page, totalPages, data.totalRecords, data.data.length);
  } catch (err) {
    console.error('Records fetch error:', err);
    recordsTableBody.innerHTML = `<tr><td colspan="14" class="empty-msg">Server se connect nahi ho paya.</td></tr>`;
  } finally {
    loader.classList.add('hidden');
  }
}

// Table rows render karna
function renderTable(records, page, pageLimit) {
  if (!records || records.length === 0) {
    recordsTableBody.innerHTML = `<tr><td colspan="14" class="empty-msg">Is filter ke liye koi record nahi mila.</td></tr>`;
    return;
  }

  const startIndex = (page - 1) * pageLimit;

  recordsTableBody.innerHTML = records
    .map((rec, idx) => {
      const isReg = rec.record_type === 'land_registration';
      const typeBadge = isReg
        ? `<span class="badge badge-reg">Registration</span>`
        : `<span class="badge badge-tax">Land Tax</span>`;

      let regOrStatus = '-';
      if (isReg) {
        regOrStatus = `<strong>${rec.registration_no || '-'}</strong>`;
      } else if (rec.status) {
        const statusClass = rec.status.toLowerCase() === 'paid' ? 'badge-paid' : 'badge-pending';
        regOrStatus = `<span class="badge ${statusClass}">${rec.status.toUpperCase()}</span>`;
      }

      return `
        <tr>
          <td>${startIndex + idx + 1}</td>
          <td>${typeBadge}</td>
          <td>${rec.year || '-'}</td>
          <td>${rec.taluka || '-'}</td>
          <td>${rec.village || '-'}</td>
          <td>${rec.gat_number || '-'}</td>
          <td><strong>${rec.owner_name || '-'}</strong></td>
          <td style="text-transform: capitalize;">${rec.land_use || '-'}</td>
          <td>${rec.area_acre ?? '-'}</td>
          <td>${formatDate(rec.date)}</td>
          <td>${regOrStatus}</td>
          <td class="num-col">${isReg ? formatCurrency(rec.sale_value) : '-'}</td>
          <td class="num-col">${isReg ? formatCurrency(rec.stamp_duty) : '-'}</td>
          <td class="num-col">${!isReg ? formatCurrency(rec.tax_amount) : '-'}</td>
        </tr>
      `;
    })
    .join('');
}

// Pagination buttons aur text update karna
function updatePaginationControls(page, totalPgs, totalRecs, currentCount) {
  pageInfo.textContent = `Page ${page.toLocaleString('en-IN')} of ${totalPgs.toLocaleString('en-IN')}`;

  if (totalRecs === 0) {
    showingInfo.textContent = `(Showing 0 of 0)`;
  } else {
    const from = (page - 1) * limit + 1;
    const to = from + currentCount - 1;
    showingInfo.textContent = `(Showing ${from.toLocaleString('en-IN')} - ${to.toLocaleString('en-IN')} of ${totalRecs.toLocaleString('en-IN')})`;
  }

  firstPageBtn.disabled = page <= 1;
  prevPageBtn.disabled = page <= 1;
  nextPageBtn.disabled = page >= totalPgs;
  lastPageBtn.disabled = page >= totalPgs;
}

// Search button click (Summary + Table dono refresh honge, page 1 se)
async function handleSearch() {
  currentPage = 1;
  await Promise.all([loadSummary(), loadRecords()]);
}

searchBtn.addEventListener('click', handleSearch);

// Reset button click
resetBtn.addEventListener('click', async () => {
  yearFilter.value = 'all';
  talukaFilter.value = 'all';
  populateVillagesDropdown(allVillagesCache);
  villageFilter.value = 'all';
  typeFilter.value = 'all';
  await handleSearch();
});

// Pagination Button Listeners (Sirf table reload hoga, summary dobara calculate karne ki zaroorat nahi!)
firstPageBtn.addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage = 1;
    loadRecords();
  }
});

prevPageBtn.addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage--;
    loadRecords();
  }
});

nextPageBtn.addEventListener('click', () => {
  if (currentPage < totalPages) {
    currentPage++;
    loadRecords();
  }
});

lastPageBtn.addEventListener('click', () => {
  if (currentPage < totalPages) {
    currentPage = totalPages;
    loadRecords();
  }
});

// Export button (Streaming CSV download)
exportBtn.addEventListener('click', () => {
  const originalText = exportBtn.textContent;
  exportBtn.disabled = true;
  exportBtn.textContent = '⏳ Preparing Download...';

  const query = getFilterQueryParams(false);
  window.location.href = `/api/records/export?${query}`;

  // 2.5 second baad button wapas normal kar do
  setTimeout(() => {
    exportBtn.disabled = false;
    exportBtn.textContent = originalText;
  }, 2500);
});

// Page load hote hi initial data fetch karo
window.addEventListener('DOMContentLoaded', async () => {
  await loadDropdownFilters();
  await handleSearch();
});