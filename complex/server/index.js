const keys = require('./keys');

// Express App Setup
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Postgres Client Setup
const { Pool } = require('pg');
const pgClient = new Pool({
  user: keys.pgUser,
  host: keys.pgHost,
  database: keys.pgDatabase,
  password: keys.pgPassword,
  port: keys.pgPort,
  ssl:
    process.env.NODE_ENV !== 'production'
      ? false
      : { rejectUnauthorized: false },
});

pgClient.on('connect', (client) => {
  client
    .query('CREATE TABLE IF NOT EXISTS values (number INT)')
    .catch((err) => console.error(err));
});

// Redis Client Setup
const redis = require('redis');
const redisClient = redis.createClient({
  host: keys.redisHost,
  port: keys.redisPort,
  retry_strategy: () => 1000,
});
const redisPublisher = redisClient.duplicate();

// Express route handlers

app.get('/', (req, res) => {
  res.send('Hi');
});

app.get('/values/all', async (req, res) => {
  try {
    const values = await pgClient.query('SELECT * from values');
    res.send(values.rows);
  } catch (err) {
    console.error('Error fetching all values:', err);
    res.status(500).send([]);
  }
});

app.get('/values/current', async (req, res) => {
  redisClient.hgetall('values', (err, values) => {
    if (err) {
      console.error('Error fetching current values:', err);
      return res.status(500).send({});
    }
    res.send(values || {});
  });
});

app.post('/values', async (req, res) => {
  const index = req.body.index;

  if (index === undefined || index === null || String(index).trim() === '') {
    return res.status(422).send('Index cannot be empty');
  }

  const parsedIndex = parseInt(index, 10);

  if (isNaN(parsedIndex)) {
    return res.status(422).send('Index must be a valid number');
  }

  if (parsedIndex > 40) {
    return res.status(422).send('Index too high');
  }

  if (parsedIndex < 0) {
    return res.status(422).send('Index must be 0 or greater');
  }

  try {
    redisClient.hset('values', parsedIndex, 'Nothing yet!');
    redisPublisher.publish('insert', parsedIndex);
    await pgClient.query('INSERT INTO values(number) VALUES($1)', [parsedIndex]);

    res.send({ working: true });
  } catch (err) {
    console.error('Error saving value:', err);
    res.status(500).send({ error: 'Failed to process index' });
  }
});

app.listen(5000, (err) => {
  console.log('Listening');
});
