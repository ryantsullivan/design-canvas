export default function Film() {
  return (
    <video
      src="assets/two-colours.webm"
      autoPlay
      muted
      loop
      playsInline
      style={{ width: '100%', height: '100vh', objectFit: 'cover', display: 'block' }}
    />
  );
}
