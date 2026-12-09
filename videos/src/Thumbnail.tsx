// Devpost thumbnail for The Advocate (3:2). Shown small on the project gallery card, so it carries one idea, the name
// and very few words. Three variants, rendered as stills: npx remotion still src/index.ts Thumbnail out/thumb-a.png --props='{"v":"a"}'
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { Backdrop, Icon } from './components/motion';
import { ACCENT, C, fontFamily, monoFamily } from './lib/theme';

const ACC = ACCENT.adv.main;

const Wordmark: React.FC<{ size?: number }> = ({ size = 64 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.3 }}>
    <div style={{ width: size * 1.25, height: size * 1.25, borderRadius: size * 0.3, background: `linear-gradient(135deg, ${ACC}, #6E5BD8)`, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 40px ${ACCENT.adv.glow}` }}>
      <Icon name="scale" size={size * 0.8} color="#fff" stroke={2.2} />
    </div>
    <div style={{ fontFamily, fontWeight: 800, fontSize: size, color: C.text, letterSpacing: -1 }}>The Advocate</div>
  </div>
);

const Panel: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ background: 'linear-gradient(180deg, #1A2547, #131C38)', border: `1px solid ${C.line}`, borderRadius: 28, boxShadow: '0 30px 80px rgba(0,0,0,0.5)', color: C.text, fontFamily, ...style }}>{children}</div>
);

const Chip: React.FC<{ label: string; color: string; solid?: boolean; size?: number }> = ({ label, color, solid, size = 40 }) => (
  <div style={{ fontFamily: monoFamily, fontWeight: 800, fontSize: size, color: solid ? '#0B1024' : color, background: solid ? color : 'transparent', border: `3px solid ${color}`, borderRadius: 14, padding: `${size * 0.15}px ${size * 0.4}px` }}>{label}</div>
);

/** A: the claim in one card: agreed E3, the decline cites E4, Jira refuses. */
const VariantA: React.FC = () => (
  <AbsoluteFill style={{ padding: 80, justifyContent: 'space-between' }}>
    <Wordmark size={70} />
    <div style={{ fontFamily, fontWeight: 800, fontSize: 84, lineHeight: 1.08, color: C.text, letterSpacing: -1.5 }}>
      Hear the customer&rsquo;s side <span style={{ color: ACC }}>before</span> a claim is declined
    </div>
    <Panel style={{ padding: '34px 40px', display: 'flex', alignItems: 'center', gap: 34 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
        <div style={{ fontSize: 30, color: C.sub, fontWeight: 700 }}>Agreed</div>
        <Chip label="E3" color={C.green} solid size={60} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
        <div style={{ fontSize: 30, color: C.sub, fontWeight: 700 }}>Decline cites</div>
        <Chip label="E4" color={C.red} size={60} />
      </div>
      <div style={{ flex: 1 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, background: 'rgba(255,92,92,0.14)', border: `2px solid ${C.red}`, borderRadius: 18, padding: '20px 26px' }}>
        <Icon name="block" size={64} color={C.red} stroke={2.6} />
        <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.1 }}>Jira refuses<br />the decline</div>
      </div>
    </Panel>
  </AbsoluteFill>
);

/** B: one big word. */
const VariantB: React.FC = () => (
  <AbsoluteFill style={{ padding: 80, justifyContent: 'center', alignItems: 'center', gap: 46 }}>
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ fontFamily, fontWeight: 900, fontSize: 210, color: C.text, letterSpacing: -6, opacity: 0.92 }}>Declined?</div>
      <div style={{ position: 'absolute', right: -70, top: -80, transform: 'rotate(8deg)', border: `10px solid ${C.red}`, color: C.red, borderRadius: 22, padding: '6px 34px', fontFamily, fontWeight: 900, fontSize: 84, letterSpacing: 6, background: 'rgba(7,13,28,0.85)' }}>NOT YET</div>
    </div>
    <div style={{ fontFamily, fontWeight: 700, fontSize: 52, color: C.sub, textAlign: 'center', lineHeight: 1.2 }}>
      First, answer the case <span style={{ color: ACC }}>for the customer</span>
    </div>
    <Wordmark size={64} />
  </AbsoluteFill>
);

/** C: the editions line: which wording did the customer agree to? */
const VariantC: React.FC = () => {
  const eds = [
    { e: 'E1', note: '' },
    { e: 'E2', note: '' },
    { e: 'E3', note: 'agreed', color: C.green },
    { e: 'E4', note: 'quoted: cl. 4.7', color: C.red },
  ];
  return (
    <AbsoluteFill style={{ padding: '70px 80px', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Wordmark size={66} />
        <div style={{ fontFamily, fontWeight: 700, fontSize: 34, color: C.sub, textAlign: 'right', lineHeight: 1.25 }}>Insurance claims<br />Jira + Confluence</div>
      </div>
      <div style={{ fontFamily, fontWeight: 800, fontSize: 92, lineHeight: 1.04, color: C.text, letterSpacing: -1.5 }}>
        Claim declined on the <span style={{ color: C.red }}>wrong policy edition</span>?
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0 }}>
        {eds.map((d, i) => (
          <React.Fragment key={d.e}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: 200 }}>
              <div style={{ width: 150, height: 150, borderRadius: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: monoFamily, fontWeight: 800, fontSize: 66, color: d.color ? '#0B1024' : '#AEB8D6', background: d.color ?? 'rgba(255,255,255,0.12)', border: d.color ? 'none' : '3px solid rgba(255,255,255,0.28)', boxShadow: d.color ? `0 0 50px ${d.color}66` : 'none' }}>{d.e}</div>
              <div style={{ fontFamily, fontWeight: 800, fontSize: 40, color: d.color ?? 'transparent', height: 46, whiteSpace: 'nowrap' }}>{d.note}</div>
            </div>
            {i < eds.length - 1 && <div style={{ height: 5, width: 120, background: 'rgba(255,255,255,0.25)', marginTop: 73 }} />}
          </React.Fragment>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontFamily, fontWeight: 800, fontSize: 58, color: C.text, letterSpacing: -0.5 }}>
        <Icon name="pause" size={76} color={C.amber} stroke={2.6} /><div style={{ lineHeight: 1.12 }}>Jira holds the decline<br />until every argument is answered</div>
      </div>
    </AbsoluteFill>
  );
};

export const Thumbnail: React.FC<{ v: 'a' | 'b' | 'c' }> = ({ v }) => (
  <AbsoluteFill>
    <Backdrop glow={ACCENT.adv.glow} />
    {v === 'a' ? <VariantA /> : v === 'b' ? <VariantB /> : <VariantC />}
  </AbsoluteFill>
);
