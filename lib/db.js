import { neon, types } from '@neondatabase/serverless';

// Keep DATE columns as "YYYY-MM-DD". The driver would otherwise turn them into
// midnight in the server's timezone, which east of UTC is the previous day.
types.setTypeParser(types.builtins.DATE, (value) => value);

let _sql = null;

function getClient() {
  if (!_sql) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local and add your Neon connection string.');
    }
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

// sql is a tagged-template function; all callers use: sql`SELECT ...`
export function sql(strings, ...values) {
  return getClient()(strings, ...values);
}
