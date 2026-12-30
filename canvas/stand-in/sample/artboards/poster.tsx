export default function Poster() {
  return (
    <div style={{ position: 'relative', height: '100%', background: 'var(--color-accent-soft)' }}>
      <h1
        style={{ position: 'absolute', left: 48, top: 48, margin: 0, fontSize: 'var(--size-h1)' }}
      >
        Requests, sorted
      </h1>
      <p style={{ position: 'absolute', left: 48, top: 112, width: 280, margin: 0 }}>
        One inbox for every approval, with the context you need to decide.
      </p>
      <div
        style={{
          position: 'absolute',
          left: 48,
          top: 240,
          width: 120,
          height: 120,
          borderRadius: 'var(--radius-lg)',
          background: 'var(--color-accent)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 200,
          top: 248,
          width: 120,
          height: 80,
          borderRadius: 'var(--radius-lg)',
          background: 'var(--color-chart-2)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 420,
          top: 260,
          width: 120,
          height: 100,
          borderRadius: 'var(--radius-lg)',
          background: 'var(--color-chart-3)',
        }}
      />
    </div>
  );
}
