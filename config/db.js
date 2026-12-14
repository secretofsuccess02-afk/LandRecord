const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI;
const dbName = process.env.DB_NAME || 'land_records';

// MongoDB client setup (connection pooling ke saath taaki crores records par fast chale)
const client = new MongoClient(uri, {
  maxPoolSize: 20, // Ek saath 20 connections ready rahenge
  minPoolSize: 5,
  serverSelectionTimeoutMS: 15000, // 5 second me connect nahi hua to error dega
});

let dbInstance = null;

// Database se connect karne ka function
async function connectDB() {
  if (dbInstance) {
    return dbInstance; // Agar pehle se connected hai to wahi instance return karo
  }

  try {
    await client.connect();
    dbInstance = client.db(dbName);
    console.log(`✅ MongoDB Atlas se connection successful! Database: ${dbName}`);
    return dbInstance;
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error.message);
    process.exit(1); // Connection fail hone par server band kar do
  }
}

// Kisi bhi route se database instance lene ke liye helper function
function getDB() {
  if (!dbInstance) {
    throw new Error('Database abhi initialize nahi hua hai. Pehle connectDB() call karo.');
  }
  return dbInstance;
}

module.exports = { connectDB, getDB };