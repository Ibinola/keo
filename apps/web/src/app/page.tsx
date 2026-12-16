// Foundation shell only. The visual design and customer screens are a later milestone (Prompt 13).
export default function Home() {
  return (
    <main>
      <h1>Keo</h1>
      <p>
        Application foundation. This is a Stellar <strong>testnet</strong> hackathon build: no real
        money moves and nothing here is a finished customer screen.
      </p>
      <p>
        Service status: <a href="/api/health">/api/health</a>
      </p>
    </main>
  );
}
