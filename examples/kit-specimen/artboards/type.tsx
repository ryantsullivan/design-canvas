export default function Specimen() {
  return (
    <div
      data-dc-id="page"
      style={{
        minHeight: '100%',
        boxSizing: 'border-box',
        padding: '40px',
        background: 'var(--color-surface)',
        color: 'var(--color-text)',
        fontFamily: 'var(--font-sans)',
        fontSize: 'var(--size-md)',
      }}
    >
      <h1
        data-dc-id="title"
        style={{
          margin: '0 0 24px',
          fontSize: 'var(--size-h3)',
          lineHeight: '32px',
          fontWeight: 'var(--weight-semibold)',
        }}
      >
        {'Type'}
      </h1>
      <section style={{ marginBottom: '32px' }}>
        <h2
          style={{
            margin: '0',
            height: '40px',
            fontSize: 'var(--size-md)',
            lineHeight: '20px',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-muted)',
          }}
        >
          {'Families'}
        </h2>
        <div
          style={{ display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
        >
          <div data-dc-id="font-sans">
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: '56px', lineHeight: '64px' }}>
              Aa
            </div>
            <div
              style={{
                fontFamily: 'var(--font-sans)',
                lineHeight: '24px',
                overflowWrap: 'anywhere',
              }}
            >
              ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789
            </div>
            <div
              style={{
                fontSize: 'var(--size-xs)',
                color: 'var(--color-text-muted)',
                marginTop: '8px',
                lineHeight: '20px',
              }}
            >
              {'sans: Geist, system-ui, sans-serif'}
            </div>
          </div>
          <div data-dc-id="font-serif">
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '56px', lineHeight: '64px' }}>
              Aa
            </div>
            <div
              style={{
                fontFamily: 'var(--font-serif)',
                lineHeight: '24px',
                overflowWrap: 'anywhere',
              }}
            >
              ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789
            </div>
            <div
              style={{
                fontSize: 'var(--size-xs)',
                color: 'var(--color-text-muted)',
                marginTop: '8px',
                lineHeight: '20px',
              }}
            >
              {"serif: 'Source Serif 4', Georgia, serif"}
            </div>
          </div>
          <div data-dc-id="font-mono">
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '56px', lineHeight: '64px' }}>
              Aa
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                lineHeight: '24px',
                overflowWrap: 'anywhere',
              }}
            >
              ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789
            </div>
            <div
              style={{
                fontSize: 'var(--size-xs)',
                color: 'var(--color-text-muted)',
                marginTop: '8px',
                lineHeight: '20px',
              }}
            >
              {"mono: 'Geist Mono', ui-monospace, monospace"}
            </div>
          </div>
        </div>
      </section>
      <section style={{ marginBottom: '32px' }}>
        <h2
          style={{
            margin: '0',
            height: '40px',
            fontSize: 'var(--size-md)',
            lineHeight: '20px',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-muted)',
          }}
        >
          {'Sizes'}
        </h2>
        <div
          data-dc-id="size-display"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '89px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'display'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'3.5rem'}
          </div>
          <div style={{ fontSize: 'var(--size-display)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h1"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '66px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h1'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'2.375rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h1)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h2"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '55px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h2'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.875rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h2)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h3"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '48px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h3'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.5rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h3)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h4"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '42px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h4'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.25rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h4)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h5"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h5'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.0625rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h5)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-body"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'body'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1rem'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-h6"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'h6'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0.9375rem'}
          </div>
          <div style={{ fontSize: 'var(--size-h6)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-md"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'md'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0.875rem'}
          </div>
          <div style={{ fontSize: 'var(--size-md)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-sm"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'sm'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0.8125rem'}
          </div>
          <div style={{ fontSize: 'var(--size-sm)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="size-xs"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'xs'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0.75rem'}
          </div>
          <div style={{ fontSize: 'var(--size-xs)', lineHeight: '1.3' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
      </section>
      <section style={{ marginBottom: '32px' }}>
        <h2
          style={{
            margin: '0',
            height: '40px',
            fontSize: 'var(--size-md)',
            lineHeight: '20px',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-muted)',
          }}
        >
          {'Weights'}
        </h2>
        <div
          data-dc-id="weight-regular"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'regular'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'400'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', fontWeight: 'var(--weight-regular)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="weight-medium"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'medium'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'500'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', fontWeight: 'var(--weight-medium)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="weight-semibold"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'semibold'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'600'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', fontWeight: 'var(--weight-semibold)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
      </section>
      <section style={{ marginBottom: '32px' }}>
        <h2
          style={{
            margin: '0',
            height: '40px',
            fontSize: 'var(--size-md)',
            lineHeight: '20px',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-muted)',
          }}
        >
          {'Letter spacing'}
        </h2>
        <div
          data-dc-id="tracking-tight"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'tight'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'-0.02em'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', letterSpacing: 'var(--tracking-tight)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="tracking-normal"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'normal'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0em'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', letterSpacing: 'var(--tracking-normal)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
        <div
          data-dc-id="tracking-wide"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '40px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'wide'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'0.02em'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', letterSpacing: 'var(--tracking-wide)' }}>
            {'Twelve orders wait for approval'}
          </div>
        </div>
      </section>
      <section style={{ marginBottom: '32px' }}>
        <h2
          style={{
            margin: '0',
            height: '40px',
            fontSize: 'var(--size-md)',
            lineHeight: '20px',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-muted)',
          }}
        >
          {'Line height'}
        </h2>
        <div
          data-dc-id="leading-tight"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '96px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'tight'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.15'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', lineHeight: 'var(--leading-tight)' }}>
            {
              'Twelve orders wait for approval. The oldest has waited for three days, and two of them are for the same customer. Approve them together, or open one to see what it is for and who asked for it.'
            }
          </div>
        </div>
        <div
          data-dc-id="leading-snug"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '96px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'snug'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.4'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', lineHeight: 'var(--leading-snug)' }}>
            {
              'Twelve orders wait for approval. The oldest has waited for three days, and two of them are for the same customer. Approve them together, or open one to see what it is for and who asked for it.'
            }
          </div>
        </div>
        <div
          data-dc-id="leading-body"
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 200px minmax(0, 1fr)',
            alignItems: 'center',
            minHeight: '96px',
          }}
        >
          <div style={{ fontSize: 'var(--size-sm)' }}>{'body'}</div>
          <div
            style={{
              fontSize: 'var(--size-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {'1.6'}
          </div>
          <div style={{ fontSize: 'var(--size-body)', lineHeight: 'var(--leading-body)' }}>
            {
              'Twelve orders wait for approval. The oldest has waited for three days, and two of them are for the same customer. Approve them together, or open one to see what it is for and who asked for it.'
            }
          </div>
        </div>
      </section>
    </div>
  );
}
