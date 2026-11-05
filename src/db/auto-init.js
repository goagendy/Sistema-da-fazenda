const { init } = require('./init');
const { seed } = require('./seed');
async function prepararBanco() {
  if (process.env.RESET_ADMIN_PASSWORD === '1' && (!process.env.SEED_USERNAME || !process.env.SEED_PASSWORD)) throw new Error('Para recuperar o acesso, configure SEED_USERNAME e SEED_PASSWORD.');
  await init();
  if (process.env.SEED_USERNAME && process.env.SEED_PASSWORD) await seed();
}
module.exports = { prepararBanco };
