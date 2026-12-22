import { ImageResponse } from 'next/og';
import { getMatchCard } from '@/lib/match-card';
import { displayFont } from '@/lib/og-font';

export const alt = 'The score of a match on Bleachers';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// The default theme's (Floodlight amber) colours, from globals.css: an image can't read CSS vars.
const CANVAS = '#0c0a08';
const INK = '#f7f5f1';
const MUTED = 'rgba(247, 245, 241, 0.4)';
const BRAND = '#ffae35';
const BRAND_INK = '#1a1206';

function statusLabel(status: string, halfTime?: boolean): string {
  if (halfTime) return 'HALF TIME';
  if (status === 'LIVE' || status === 'PAUSED') return 'LIVE';
  if (status === 'COMPLETED') return 'FULL TIME';
  if (status === 'ABANDONED') return 'ABANDONED';
  return 'UPCOMING';
}

function Side({ name, color }: { name: string; color: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 360 }}>
      <div style={{ width: 120, height: 120, borderRadius: 60, background: color }} />
      <div
        style={{
          marginTop: 28,
          fontSize: 58,
          fontWeight: 700,
          color: INK,
          textAlign: 'center',
          lineHeight: 1.15,
          // Two lines at most; a longer club name is cut short rather than pushing the score.
          maxHeight: 134,
          overflow: 'hidden',
        }}
      >
        {name}
      </div>
    </div>
  );
}

/**
 * The picture in a shared match link's preview: both teams in their colours and the score, so a
 * parent scrolling the team's group sees the result without opening it. Team logos are left out:
 * they're stored as WebP, which the image renderer can't draw.
 */
export default async function Image({ params }: { params: { id: string } }) {
  const [card, font] = await Promise.all([getMatchCard(params.id), displayFont()]);
  const options = {
    ...size,
    fonts: font ? [{ name: 'Barlow Condensed', data: font, weight: 700 as const }] : undefined,
  };

  if (!card) {
    return new ImageResponse(
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: CANVAS,
          color: INK,
          fontFamily: 'Barlow Condensed',
          fontSize: 120,
          fontWeight: 700,
          letterSpacing: 2,
        }}
      >
        BLEACHERS
      </div>,
      options,
    );
  }

  const live = card.status === 'LIVE' || card.status === 'PAUSED';
  const started = card.status !== 'SCHEDULED';
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        background: CANVAS,
        fontFamily: 'Barlow Condensed',
        padding: '56px 64px',
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ fontSize: 44, fontWeight: 700, color: INK, letterSpacing: 1 }}>BLEACHERS</div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 34,
            fontWeight: 700,
            color: live ? BRAND_INK : INK,
            background: live ? BRAND : 'rgba(255,255,255,0.08)',
            borderRadius: 999,
            padding: '10px 26px',
            letterSpacing: 2,
          }}
        >
          {statusLabel(card.status, card.halfTime)}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flex: 1,
          width: '100%',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Side name={card.homeName} color={card.homeColor} />
        <div
          style={{
            display: 'flex',
            fontSize: started ? 230 : 120,
            fontWeight: 700,
            color: started ? INK : MUTED,
          }}
        >
          {started ? (
            <>
              <span>{card.homeScore}</span>
              <span style={{ color: MUTED, margin: '0 22px' }}>–</span>
              <span>{card.awayScore}</span>
            </>
          ) : (
            'v'
          )}
        </div>
        <Side name={card.awayName} color={card.awayColor} />
      </div>
    </div>,
    options,
  );
}
