/** Full-page loading spinner with optional text. */
export default function Spinner({ text = 'Loading…' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4rem 2rem', gap: '1rem' }}>
      <div style={{ position: 'relative', width: 48, height: 48 }}>
        <div style={{
          width: 48, height: 48, borderRadius: '50%',
          border: '4px solid #fee2e2',
          borderTopColor: '#dc2626',
          animation: 'spin .8s linear infinite',
        }} />
      </div>
      {text && <p style={{ color: '#6b7280', fontSize: '.9rem', margin: 0, fontWeight: 500 }}>{text}</p>}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
