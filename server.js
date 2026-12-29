import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();

const server = app.listen(PORT, () => {
  console.log(`UserHub is running at http://localhost:${PORT}`);
  console.log('Data lives in memory and resets when the server restarts.');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Set a different PORT and try again.`);
    process.exit(1);
  }
  throw err;
});
