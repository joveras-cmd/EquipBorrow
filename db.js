// db.js - one shared connection POOL for the whole app.
// Every query in the project uses "?" placeholders (parameterised queries),
// so user input can never be read as SQL (prevents SQL injection).
const mysql = require('mysql2/promise');
require('dotenv').config();

// Philippine time has no daylight saving, so a fixed offset is enough.
const UTC_OFFSET = process.env.APP_UTC_OFFSET || '+08:00';

// Encrypted (TLS) connection to the database. Managed databases (TiDB Cloud, Aiven, ...) require it.
// DB_SSL=true turns it on. DB_SSL_CA is only needed if the provider gives you its own certificate file:
// paste the certificate text into the variable (line breaks may be written as \n).
function sslOptions() {
  if (String(process.env.DB_SSL || '').toLowerCase() !== 'true') return undefined;
  const ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };   // the server's certificate IS checked
  if (process.env.DB_SSL_CA) ssl.ca = process.env.DB_SSL_CA.replace(/\\n/g, '\n');
  return ssl;
}

const db = mysql.createPool({
  host:     process.env.DB_HOST,
  port:     Number(process.env.DB_PORT || 3306),
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: sslOptions(),
  timezone: UTC_OFFSET,              // how dates are converted between JavaScript and MySQL
  waitForConnections: true,
  connectionLimit: 5,                // free database plans allow only a few connections
  enableKeepAlive: true
});

// Every new connection also uses Philippine time, so NOW() and CURDATE() in SQL
// match the times people type in the forms (hosting servers run in UTC otherwise).
db.pool.on('connection', (conn) => conn.query(`SET time_zone = '${UTC_OFFSET}'`));

module.exports = { db };