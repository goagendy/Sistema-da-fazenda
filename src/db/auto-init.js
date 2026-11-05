const { init } = require('./init');
const { seed } = require('./seed');
async function prepararBanco() {
  await init();
  if (process.env.SEED_USERNAME && process.env.SEED_PASSWORD) await seed();
}
module.exports = { prepararBanco };
