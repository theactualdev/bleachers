'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import type { TeamColors } from '@bleachers/types';
import { Avatar } from '@/components/ui/avatar';
import { LiveDot } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

export function Scoreboard({
  homeName,
  awayName,
  homeLogo,
  awayLogo,
  homeColors,
  awayColors,
  score,
  clockLabel,
  periodLabel,
  live = true,
  homeHref,
  awayHref,
}: {
  homeName: string;
  awayName: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  homeColors: TeamColors;
  awayColors: TeamColors;
  /** Unset while it loads, or when it couldn't: shown as dashes, never as a 0–0 it isn't. */
  score?: [number, number];
  clockLabel: string;
  periodLabel: string;
  live?: boolean;
  /** When set, the team name+mark become navigation. Unset (live screen) = plain text. */
  homeHref?: string;
  awayHref?: string;
}) {
  const homeColor = homeColors.primary;
  const awayColor = awayColors.primary;
  return (
    <div className="glass rim relative overflow-hidden rounded-xl p-4 sm:p-5">
      {/* Team-coloured light bleeding up from behind the glass. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 opacity-40 blur-2xl"
        style={{
          background: `radial-gradient(60% 100% at 12% 100%, ${homeColor}, transparent 70%), radial-gradient(60% 100% at 88% 100%, ${awayColor}, transparent 70%)`,
        }}
      />
      <div className="relative">
        <div className="text-ink-3 mb-3 flex items-center justify-center gap-2">
          {live && <LiveDot />}
          <span className="text-eyebrow">
            {periodLabel} · {clockLabel}
          </span>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:items-center sm:gap-3">
          <TeamBlock
            name={homeName}
            logo={homeLogo}
            colors={homeColors}
            align="left"
            href={homeHref}
          />
          {/* Named so a screen reader hears "Score 1–0" (not "1 dot 0"), and announces changes. */}
          <div
            role="status"
            aria-label={score ? `Score ${score[0]}–${score[1]}` : 'Score not loaded'}
            className={cn(
              'font-display tabnums text-score flex items-center gap-2.5 self-center leading-none',
              score ? 'text-ink-1' : 'text-ink-3',
            )}
          >
            <motion.span key={score?.[0] ?? -1} initial={{ scale: 1.3 }} animate={{ scale: 1 }}>
              {score?.[0] ?? '–'}
            </motion.span>
            <span className="text-ink-3 text-4xl">·</span>
            <motion.span
              key={(score?.[1] ?? -1) + 1000}
              initial={{ scale: 1.3 }}
              animate={{ scale: 1 }}
            >
              {score?.[1] ?? '–'}
            </motion.span>
          </div>
          <TeamBlock
            name={awayName}
            logo={awayLogo}
            colors={awayColors}
            align="right"
            href={awayHref}
          />
        </div>
      </div>
    </div>
  );
}

function TeamBlock({
  name,
  logo,
  colors,
  align,
  href,
}: {
  name: string;
  logo?: string | null;
  colors: TeamColors;
  align: 'left' | 'right';
  href?: string;
}) {
  const block = (
    // On a phone the badge goes above the name: beside the score there isn't room for both.
    <div
      className={`flex min-w-0 flex-col items-center gap-1.5 sm:gap-2 ${align === 'right' ? 'sm:flex-row-reverse' : 'sm:flex-row'}`}
    >
      <Avatar src={logo} name={name} color={colors} size="sm" shape="square" />
      <span
        className={`text-ink-1 line-clamp-2 min-w-0 max-w-full break-words text-center text-sm font-semibold leading-tight ${align === 'right' ? 'sm:text-right' : 'sm:text-left'}`}
      >
        {name}
      </span>
    </div>
  );
  // The link is transparent chrome: identical markup and classes, just tappable.
  return href ? (
    <Link href={href} className="min-w-0">
      {block}
    </Link>
  ) : (
    block
  );
}
