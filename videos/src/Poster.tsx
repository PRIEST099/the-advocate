// The proof poster (1600x900): Devpost gallery image 1, the README hero and the video end card.
// Render: npx remotion still src/index.ts Poster out/poster/advocate-proof-poster.png
//
// Sources, so every word can be checked:
// - Editions and dates: apps/advocate/src/core/demo/fixtures.ts (HOME_PLUS_VERSIONS; CLM-1 agreedOn 2023-09-14,
//   decline cites E4 clause 4.7 "gradual leakage", added in E4).
// - Middle: one frame (t = 42 s) of public/rec/adv.mp4, the Dec 4 screen recording of the demo site (development
//   build), copied to public/poster/clm1-refused-frame.png and cropped, not redrawn. The message text comes from
//   apps/advocate/src/triggers/gate.ts. The stored frame keeps only the three crop regions below at their original
//   positions (everything else, including the account avatar and Jira chrome, is blanked white), so the offsets still hold.
// - Gate rule in column 2: apps/advocate/src/core/state/gate.ts (a conceded decisive argument is DECISIVE_CONCEDED).
// - Figures: apps/advocate/evaluation/fos3/RESULTS.md, "All three sealed tests together".
import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { Backdrop, Icon } from './components/motion';
import { ACCENT, C, fontFamily, monoFamily } from './lib/theme';

const ACC = ACCENT.adv.main;
const FRAME = 'poster/clm1-refused-frame.png';

/** A crop of the 1920x1080 recording frame, shown at `scale`. */
const Crop: React.FC<{ x: number; y: number; w: number; h: number; scale?: number; style?: React.CSSProperties }> = ({ x, y, w, h, scale = 1, style }) => (
  <div style={{ width: w * scale, height: h * scale, overflow: 'hidden', position: 'relative', borderRadius: 10, background: '#fff', ...style }}>
    <Img src={staticFile(FRAME)} style={{ position: 'absolute', left: -x * scale, top: -y * scale, width: 1920 * scale, height: 1080 * scale, maxWidth: 'none' }} />
  </div>
);

const Column: React.FC<{ n: number; title: string; width: number; children: React.ReactNode }> = ({ n, title, width, children }) => (
  <div style={{ width, display: 'flex', flexDirection: 'column', background: 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.035))', border: `1px solid ${C.line}`, borderRadius: 22, padding: '20px 22px', boxShadow: '0 24px 60px rgba(0,0,0,0.4)' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
      <div style={{ width: 38, height: 38, borderRadius: 10, background: ACC, color: '#0B1024', fontWeight: 900, fontSize: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</div>
      <div style={{ fontSize: 27, fontWeight: 800, letterSpacing: -0.5, whiteSpace: 'nowrap' }}>{title}</div>
    </div>
    {children}
  </div>
);

const Edition: React.FC<{ id: string; from: string; color?: string; children?: React.ReactNode; last?: boolean }> = ({ id, from, color, children, last }) => (
  <div style={{ display: 'flex', gap: 14 }}>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ width: 66, height: 50, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: monoFamily, fontWeight: 800, fontSize: 28, color: color ? '#0B1024' : '#AEB8D6', background: color ?? 'rgba(255,255,255,0.10)', border: color ? 'none' : '2px solid rgba(255,255,255,0.25)', boxShadow: color ? `0 0 28px ${color}55` : 'none', flexShrink: 0 }}>{id}</div>
      {!last && <div style={{ width: 4, flex: 1, minHeight: 12, background: 'rgba(255,255,255,0.2)' }} />}
    </div>
    <div style={{ paddingTop: 10, paddingBottom: last ? 0 : 24, flex: 1 }}>
      <div style={{ fontSize: 22, color: C.sub, fontWeight: 600 }}>in force from {from}</div>
      {children}
    </div>
  </div>
);

const Fig: React.FC<{ big: string; children: React.ReactNode; color?: string }> = ({ big, children, color = C.text }) => (
  <div style={{ padding: '7px 0', borderTop: `1px solid ${C.line}` }}>
    <div style={{ fontSize: 38, fontWeight: 900, color, letterSpacing: -0.5, lineHeight: 1.05 }}>{big}</div>
    <div style={{ fontSize: 22, color: C.sub, lineHeight: 1.25, marginTop: 3 }}>{children}</div>
  </div>
);

export const Poster: React.FC = () => (
  <AbsoluteFill style={{ fontFamily, color: C.text }}>
    <Backdrop glow={ACCENT.adv.glow} />
    <AbsoluteFill style={{ padding: '24px 32px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Title */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
          <div style={{ width: 62, height: 62, borderRadius: 16, background: `linear-gradient(135deg, ${ACC}, #6E5BD8)`, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 34px ${ACCENT.adv.glow}` }}>
            <Icon name="scale" size={40} color="#fff" stroke={2.2} />
          </div>
          <div style={{ fontWeight: 900, fontSize: 48, letterSpacing: -1 }}>The Advocate</div>
        </div>
        <div style={{ width: 2, alignSelf: 'stretch', background: C.line }} />
        <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.25 }}>
          Argues the customer&rsquo;s side from the policy wording they agreed to. <span style={{ color: ACC }}>Jira holds the decline until every argument is answered.</span>
        </div>
      </div>

      {/* Three columns */}
      <div style={{ flex: 1, display: 'flex', gap: 20, minHeight: 0 }}>
        <Column n={1} title="Which wording applies?" width={420}>
          <div style={{ fontSize: 22, color: C.sub, marginBottom: 14, lineHeight: 1.3 }}>Demo claim CLM-1. Editions from Confluence page history.</div>
          <Edition id="E1" from="1 Jan 2021" />
          <Edition id="E2" from="1 Apr 2022" />
          <Edition id="E3" from="1 Apr 2023" color={C.green}>
            <div style={{ fontSize: 23, fontWeight: 800, color: C.green, marginTop: 4, lineHeight: 1.25 }}>Customer agreed</div>
            <div style={{ fontSize: 22, lineHeight: 1.3 }}>14 Sep 2023. No clause 4.7 in this wording.</div>
          </Edition>
          <Edition id="E4" from="1 Apr 2024" color={C.red} last>
            <div style={{ fontSize: 23, fontWeight: 800, color: C.red, marginTop: 4, lineHeight: 1.25 }}>Decline quotes cl. 4.7</div>
            <div style={{ fontSize: 22, lineHeight: 1.3 }}>The gradual-leakage exclusion, first added in E4.</div>
          </Edition>
          <div style={{ marginTop: 'auto', fontSize: 22, color: C.sub, lineHeight: 1.3 }}>
            Overturn risk score when the decline is proposed: <b style={{ color: C.text }}>78/100</b>
          </div>
        </Column>

        <Column n={2} title="Jira refuses the decline" width={648}>
          <div style={{ fontSize: 22, color: C.sub, marginBottom: 12, lineHeight: 1.3 }}>The handler moves CLM-1 to Declined. Jira&rsquo;s own message:</div>
          <Crop x={72} y={819} w={600} h={188} style={{ borderRadius: 11, boxShadow: `0 0 0 3px ${C.red}, 0 0 40px rgba(255,92,92,0.35)` }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 16 }}>
            <div style={{ fontSize: 22, color: C.sub }}>The status stays</div>
            <Crop x={1236} y={166} w={254} h={60} />
          </div>
          <div style={{ fontSize: 22, color: C.sub, marginTop: 16, marginBottom: 10 }}>Same screen, the app&rsquo;s panel on the issue:</div>
          <Crop x={66} y={558} w={606} h={52} scale={0.99} />
          <div style={{ marginTop: 14, fontSize: 23, lineHeight: 1.35 }}>
            The decline goes out only when each argument is <b>rebutted with a reason</b>, or <b>conceded</b> if not decisive.
          </div>
          <div style={{ marginTop: 'auto', display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 22, color: C.sub, lineHeight: 1.3 }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0B1024', background: C.sub, borderRadius: 6, padding: '3px 8px', marginTop: 3, flexShrink: 0 }}>REAL SCREEN</div>
            <div>Cropped from the Dec 4 recording of the demo site (development build). Not redrawn.</div>
          </div>
        </Column>

        <Column n={3} title="Tested on sealed cases" width={428}>
          <Fig big="72" color={ACC}>real UK ombudsman decisions, 3 sealed rounds</Fig>
          <Fig big="5 of 7">wording-dispute overturns flagged (3 false alarms in 17 upheld)</Fig>
          <Fig big="0 in 13">false alarms in upheld declines (strictest round; 2 of 11 overturns flagged)</Fig>
          <Fig big="24 of 24">controls quiet (partly by design: one edition, so the edition rules cannot fire)</Fig>
          <Fig big="All 72" color={C.amber}>7 of 24 overturns flagged, 5 false alarms in 48</Fig>
        </Column>
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 23 }}>
        <div style={{ fontWeight: 700 }}>Small samples; every miss published. Outcome labels by AI agents.</div>
        <div style={{ fontFamily: monoFamily, fontSize: 22, color: C.sub }}>github.com/PRIEST099/the-advocate</div>
      </div>
    </AbsoluteFill>
  </AbsoluteFill>
);
