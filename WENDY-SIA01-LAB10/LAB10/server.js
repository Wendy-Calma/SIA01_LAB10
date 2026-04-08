const express = require('express');
const mysql = require('mysql2');
const cors = require('cors'); 
const redis = require('redis');

const app = express();
app.use(cors());

const redisClient = redis.createClient({
    url: 'redis://127.0.0.1:6379'
});

redisClient.on('error', err => console.error('Redis Client Error', err));

(async () => {
    try {
        await redisClient.connect();
        console.log('Connected to Redis server successfully');
    } catch (err) {
        console.error('Could not connect to Redis. Ensure Redis is running locally.', err);
    }
})();

const db = mysql.createConnection({
  host: 'localhost',  
  user: 'root',       
  password: '',       
  database: 'northwind'  
});

db.connect((err) => {
  if (err) {
    console.error('Database connection error: ' + err.stack);
    return;
  }
  console.log('Connected to MySQL database');
});

app.get('/get-total-revenue', (req, res) => {
  const query = `
    SELECT 
        YEAR(o.OrderDate) AS year,
        SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)) AS total_revenue
    FROM orders o
    JOIN order_details od ON o.OrderID = od.OrderID
    GROUP BY year
    ORDER BY year;
  `;

  db.query(query, (err, results) => {
    if (err) {
      console.error(err);
      return res.status(500).send('Error fetching data from the database');
    }
    res.json(results); 
  });
});

app.get('/get-revenueByProduct', (req, res) => {
  const query = `
    SELECT 
        p.ProductName,
        SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)) AS revenue
    FROM order_details od
    JOIN products p ON od.ProductID = p.ProductID
    GROUP BY p.ProductName
    ORDER BY revenue DESC
    LIMIT 11; 
  `;

  db.query(query, (err, results) => {
    if (err) {
      console.error(err);
      return res.status(500).send('Error fetching data from the database');
    }
    res.json(results);  
  });
});

app.get('/get-bestSellingProduct', (req, res) => {
  const query = `
    SELECT 
        DATE_FORMAT(o.OrderDate, '%Y-%m') AS month,
        SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)) AS revenue
    FROM orders o
    JOIN order_details od ON o.OrderID = od.OrderID
    GROUP BY month
    ORDER BY month;
  `;

  db.query(query, (err, results) => {
    if (err) {
      console.error(err);
      return res.status(500).send('Error fetching data from the database');
    }
    res.json(results); 
  });
});

app.get('/get-topCustomers', (req, res) => {
  const query = `
    SELECT 
        c.CompanyName,
        SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)) AS total_spent
    FROM customers c
    JOIN orders o ON c.CustomerID = o.CustomerID
    JOIN order_details od ON o.OrderID = od.OrderID
    GROUP BY c.CompanyName
    ORDER BY total_spent DESC
    LIMIT 10;
  `;

  db.query(query, (err, results) => {
    if (err) {
      console.error(err);
      return res.status(500).send('Error fetching data from the database');
    }
    res.json(results); 
  });
});

app.get('/get-calendar-orders', async (req, res) => {
    const cacheKey = 'northwind:calendar_orders';
    const ttl = 300; // 5mins TTL (Time To Live)

    try {
        const startTime = performance.now();
        
        //attempt to retrieve data from Redis Cache
        const cachedData = await redisClient.get(cacheKey);

        if (cachedData) {
            const endTime = performance.now();
            console.log(`[REDIS] Cache Hit! Serving from memory. Time: ${(endTime - startTime).toFixed(4)}ms`);
            return res.json(JSON.parse(cachedData));
        }
        
        const query = `
            SELECT 
                o.OrderID AS id, 
                CONCAT(c.CompanyName, ' $', ROUND(SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)), 2)) AS title, 
                o.OrderDate AS start 
            FROM orders o 
            JOIN customers c ON o.CustomerID = c.CustomerID 
            JOIN order_details od ON o.OrderID = od.OrderID 
            GROUP BY o.OrderID;
        `;

        db.query(query, async (err, results) => {
            if (err) {
                console.error("SQL Error:", err);
                return res.status(500).send('Database error');
            }

            const endTime = performance.now();
            console.log(`[MYSQL] Cache Miss! Querying DB. Time: ${(endTime - startTime).toFixed(4)}ms`);

            // 3. Save the result into Redis for future requests
            await redisClient.setEx(cacheKey, ttl, JSON.stringify(results));
            res.json(results);
        });

    } catch (error) {
        console.error('System error during Redis operation:', error);
        res.status(500).send('Internal Server Error');
    }
});

app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000');
});
