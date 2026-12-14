const express = require('express');
const router = express.Router();
const { getDB } = require('../config/db');

let filtersCache = null;
let filtersCacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

function buildFilterQuery(queryParams) {
  const filter = {};
  const { year, taluka, village, record_type } = queryParams;

  // Compound index (year, taluka, record_type) ke order me filters
  if (year && year !== 'all') {
    const parsedYear = Number(year);
    filter.year = !isNaN(parsedYear) ? parsedYear : year;
  }

  if (taluka && taluka !== 'all') {
    filter.taluka = taluka.trim();
  }

  if (record_type && record_type !== 'all') {
    filter.record_type = record_type.trim();
  }

  // Village par alag index laga hai
  if (village && village !== 'all') {
    filter.village = village.trim();
  }

  return filter;
}

// Helper: CSV cell me comma, quote ya newline ho to safely wrap karne ke liye
function escapeCsvValue(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// ==========================================
// 1. GET /api/records (Server-side Pagination)
// ==========================================
router.get('/', async (req, res) => {
  try {
    const db = getDB();
    const collection = db.collection(process.env.COLLECTION_NAME || 'records');

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const filter = buildFilterQuery(req.query);

    const [records, totalRecords] = await Promise.all([
      collection.find(filter).project({ _id: 0 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);

    res.json({
      success: true,
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
      data: records,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// 2. GET /api/records/summary (DB Aggregation)
// ==========================================
router.get('/summary', async (req, res) => {
  try {
    const db = getDB();
    const collection = db.collection(process.env.COLLECTION_NAME || 'records');
    const filter = buildFilterQuery(req.query);

    const pipeline = [
      { $match: filter },
      {
        $group: {
          _id: null,
          totalRecords: { $sum: 1 },
          totalTaxAmount: { $sum: { $ifNull: ['$tax_amount', 0] } },
          totalSaleValue: { $sum: { $ifNull: ['$sale_value', 0] } },
        },
      },
      { $project: { _id: 0, totalRecords: 1, totalTaxAmount: 1, totalSaleValue: 1 } },
    ];

    const result = await collection.aggregate(pipeline).toArray();
    const summary = result[0] || { totalRecords: 0, totalTaxAmount: 0, totalSaleValue: 0 };

    res.json({ success: true, summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// 3. GET /api/records/filters (Dropdown options)
// ==========================================
router.get('/filters', async (req, res) => {
  try {
    const db = getDB();
    const collection = db.collection(process.env.COLLECTION_NAME || 'records');
    const { taluka } = req.query;

    if (taluka && taluka !== 'all') {
      const villages = await collection.distinct('village', { taluka: taluka.trim() });
      return res.json({
        success: true,
        villages: villages.filter(Boolean).sort(),
      });
    }

    const now = Date.now();
    if (filtersCache && now - filtersCacheTime < CACHE_TTL_MS) {
      return res.json({ success: true, cached: true, ...filtersCache });
    }

    const [years, talukas, villages] = await Promise.all([
      collection.distinct('year'),
      collection.distinct('taluka'),
      collection.distinct('village'),
    ]);

    filtersCache = {
      years: years.filter(Boolean).sort((a, b) => b - a),
      talukas: talukas.filter(Boolean).sort(),
      villages: villages.filter(Boolean).sort(),
      record_types: ['land_registration', 'land_tax'],
    };
    filtersCacheTime = now;

    res.json({ success: true, cached: false, ...filtersCache });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// 4. GET /api/records/export (Streaming CSV)
// ==========================================
router.get('/export', async (req, res) => {
  try {
    const db = getDB();
    const collection = db.collection(process.env.COLLECTION_NAME || 'records');
    const filter = buildFilterQuery(req.query);

    // Dynamic filename banao (e.g., washim_records_2024_Karanja.csv)
    const yearTag = req.query.year && req.query.year !== 'all' ? req.query.year : 'all_years';
    const talukaTag = req.query.taluka && req.query.taluka !== 'all' ? req.query.taluka : 'all_talukas';
    const filename = `washim_land_records_${yearTag}_${talukaTag}.csv`;

    // Download headers set karo
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    // UTF-8 BOM + CSV Header Row likho (taaki Excel me directly sahi khule)
    const headers = [
      'Record Type',
      'Year',
      'District',
      'Taluka',
      'Village',
      'Gat Number',
      'Owner Name',
      'Land Use',
      'Area (Acre)',
      'Date',
      'Registration No',
      'Sale Value (INR)',
      'Stamp Duty (INR)',
      'Tax Amount (INR)',
      'Tax Status',
    ];
    res.write('\uFEFF' + headers.join(',') + '\n');

    // Cursor open karo (saara data RAM me load nahi hoga, batchSize se stream hoga)
    const cursor = collection
      .find(filter)
      .project({ _id: 0 })
      .batchSize(1000);

    for await (const doc of cursor) {
      // Agar user ne download cancel kar diya to DB cursor turant band karo
      if (res.writableEnded || req.aborted) {
        await cursor.close();
        break;
      }

      const formattedDate = doc.date ? new Date(doc.date).toISOString().split('T')[0] : '';

      const row = [
        escapeCsvValue(doc.record_type),
        escapeCsvValue(doc.year),
        escapeCsvValue(doc.district),
        escapeCsvValue(doc.taluka),
        escapeCsvValue(doc.village),
        escapeCsvValue(doc.gat_number),
        escapeCsvValue(doc.owner_name),
        escapeCsvValue(doc.land_use),
        escapeCsvValue(doc.area_acre),
        escapeCsvValue(formattedDate),
        escapeCsvValue(doc.registration_no),
        escapeCsvValue(doc.sale_value),
        escapeCsvValue(doc.stamp_duty),
        escapeCsvValue(doc.tax_amount),
        escapeCsvValue(doc.status),
      ];

      // Backpressure handle karo: agar network buffer full ho to drain hone ka wait karo
      const canContinue = res.write(row.join(',') + '\n');
      if (!canContinue) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }

    res.end();
  } catch (error) {
    console.error('❌ CSV Export error:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'CSV export fail ho gaya.' });
    } else {
      res.end();
    }
  }
});

module.exports = { router, buildFilterQuery };