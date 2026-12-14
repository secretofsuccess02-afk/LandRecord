const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const { connectDB } = require('./config/db');
const { router: recordsRouter } = require('./routes/records');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Washim Land Records API chal rahi hai!' });
});

// Saare routes /api/records ke andar chalenge:
// -> /api/records
// -> /api/records/summary
// -> /api/records/filters
app.use('/api/records', recordsRouter);

connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Server chal raha hai: http://localhost:${PORT}`);
  });
});