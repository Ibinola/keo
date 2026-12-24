// A stand-in for the exchange rate provider, on this computer only (F16, D73). The suites point
// KEO_RATES_URL at it, so no test run ever asks the real one. Every number is made up.
import { createServer } from 'node:http';

export async function startRates(rates = { USD: 1, NGN: 1500.5, GBP: 0.75, EUR: 0.9 }) {
  const updated = Math.floor(Date.now() / 1000) - 3600;
  let asked = 0;
  const server = createServer((_req, res) => {
    asked++;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        result: 'success',
        time_last_update_unix: updated,
        time_next_update_unix: updated + 86_400,
        base_code: 'USD',
        rates,
      }),
    );
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${server.address().port}/v6/latest/USD`,
    asked: () => asked,
    /** The rate date as Keo writes it. */
    day: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(updated * 1000),
    close: () => new Promise((ok) => (server.close(ok), server.closeAllConnections())),
  };
}
