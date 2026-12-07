"use client";

import React from "react";

export interface BotVisualProfile {
  color: string;
  accent: string;
  tabBg: string;
  aura: string;
  glow: string;
  quip: string;
  defaultMaxTokens: number;
  hoverScale: number;
  tiltX: number;
  tiltY: number;
  hoverZ: number;
  hoverY: number;
  clickCls: string;
  clickMs: number;
  clickMsg: string;
  dblCls: string;
  dblMs: number;
  dblMsg: string;
  holdMsg: string;
}

export const BOT_PROFILES: Record<string, BotVisualProfile> = {
  reply_guy: {
    color: "#0EA5E9",
    accent: "#38BDF8",
    tabBg: "#0369A1",
    aura: "rgba(14, 165, 233, 0.18)",
    glow: "rgba(14, 165, 233, 0.42)",
    quip: "Watching your mentions!",
    defaultMaxTokens: 15000,
    hoverScale: 1.05,
    tiltX: 8,
    tiltY: 11,
    hoverZ: -5,
    hoverY: 0,
    clickCls: "bot-react-echo",
    clickMs: 480,
    clickMsg: "Loud and clear!",
    dblCls: "bot-react-bass",
    dblMs: 620,
    dblMsg: "Echo amplified!",
    holdMsg: "Signal locked! Running mentions",
  },
  commentator: {
    color: "#7C3AED",
    accent: "#A855F7",
    tabBg: "#6D28D9",
    aura: "rgba(124, 58, 237, 0.18)",
    glow: "rgba(124, 58, 237, 0.42)",
    quip: "Ready to drop smart takes!",
    defaultMaxTokens: 25000,
    hoverScale: 1.05,
    tiltX: 10,
    tiltY: 12,
    hoverZ: 0,
    hoverY: 0,
    clickCls: "bot-react-bounce",
    clickMs: 520,
    clickMsg: "Commentator waves hello!",
    dblCls: "bot-react-spin",
    dblMs: 780,
    dblMsg: "360° Studio Spin!",
    holdMsg: "Power surge! Commentator boosted",
  },
  curator: {
    color: "#EC4899",
    accent: "#F472B6",
    tabBg: "#BE185D",
    aura: "rgba(236, 72, 153, 0.18)",
    glow: "rgba(236, 72, 153, 0.42)",
    quip: "VIP radar on standby!",
    defaultMaxTokens: 10000,
    hoverScale: 1.06,
    tiltX: 7,
    tiltY: 9,
    hoverZ: 0,
    hoverY: -7,
    clickCls: "bot-react-nod",
    clickMs: 520,
    clickMsg: "VIP locked in!",
    dblCls: "bot-react-flipY",
    dblMs: 780,
    dblMsg: "Curator pirouette!",
    holdMsg: "VIP Spotlight activated!",
  },
  scout: {
    color: "#10B981",
    accent: "#34D399",
    tabBg: "#047857",
    aura: "rgba(16, 185, 129, 0.18)",
    glow: "rgba(16, 185, 129, 0.42)",
    quip: "Scanning live trends!",
    defaultMaxTokens: 40000,
    hoverScale: 1.05,
    tiltX: 14,
    tiltY: 16,
    hoverZ: 0,
    hoverY: -3,
    clickCls: "bot-react-dash",
    clickMs: 460,
    clickMsg: "Target acquired!",
    dblCls: "bot-react-roll",
    dblMs: 700,
    dblMsg: "360° Radar Barrel Roll!",
    holdMsg: "Hyper-scan engaged!",
  },
  postman: {
    color: "#F59E0B",
    accent: "#FBBF24",
    tabBg: "#B45309",
    aura: "rgba(245, 158, 11, 0.18)",
    glow: "rgba(245, 158, 11, 0.42)",
    quip: "Threads queued & polished!",
    defaultMaxTokens: 30000,
    hoverScale: 1.06,
    tiltX: 12,
    tiltY: 13,
    hoverZ: 4,
    hoverY: -4,
    clickCls: "bot-react-hop",
    clickMs: 500,
    clickMsg: "Special delivery!",
    dblCls: "bot-react-launch",
    dblMs: 760,
    dblMsg: "Express Jet Launch!",
    holdMsg: "Afterburners lit! Dispatching",
  },
};

interface SwarmBotModelProps {
  agentId: string;
  reactClass: string;
  svgRef: React.RefObject<SVGSVGElement>;
  eyeOffset: { x: number; y: number };
  svgStyle: React.CSSProperties;
  onMouseEnter: () => void;
  onMouseMove: (e: React.MouseEvent<SVGSVGElement>) => void;
  onMouseLeave: () => void;
  onPointerDown: () => void;
  onPointerUp: () => void;
  onClick: () => void;
  onDoubleClick: () => void;
}

export default function SwarmBotModel({
  agentId,
  reactClass,
  svgRef,
  eyeOffset,
  svgStyle,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  onPointerDown,
  onPointerUp,
  onClick,
  onDoubleClick,
}: SwarmBotModelProps) {
  const profile = BOT_PROFILES[agentId] || BOT_PROFILES.commentator;
  const eyeTransform = `translate(${eyeOffset.x.toFixed(1)}px, ${eyeOffset.y.toFixed(1)}px)`;

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 260 280"
      role="button"
      tabIndex={0}
      aria-label="Interactive 3D Agent Bot"
      style={{
        transition: "transform 180ms cubic-bezier(0.22, 1, 0.36, 1), filter 220ms ease",
        transformStyle: "preserve-3d",
        willChange: "transform",
        ...svgStyle,
      }}
      onMouseEnter={onMouseEnter}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="w-[300px] h-[300px] sm:w-[350px] sm:h-[350px] select-none cursor-pointer drop-shadow-[0_20px_30px_rgba(14,14,20,0.18)]"
    >
      <defs>
        <radialGradient id="bot-shell" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#F1EFF7" />
          <stop offset="88%" stopColor="#D8D4E6" />
          <stop offset="100%" stopColor="#B8B2CC" />
        </radialGradient>
        <radialGradient id="bot-shell-dark" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FAFAFD" />
          <stop offset="65%" stopColor="#E4E0F0" />
          <stop offset="100%" stopColor="#C2BBD6" />
        </radialGradient>
        <linearGradient id="bot-visor" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1E1B2E" />
          <stop offset="55%" stopColor="#110E1B" />
          <stop offset="100%" stopColor="#07050D" />
        </linearGradient>
        <linearGradient id="bot-accent" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={profile.accent} />
          <stop offset="100%" stopColor={profile.color} />
        </linearGradient>
        <radialGradient id="bot-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={profile.accent} stopOpacity="0.48" />
          <stop offset="100%" stopColor={profile.color} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bot-shadow-grad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0E0E14" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0E0E14" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ambient Aura */}
      <circle cx="130" cy="138" r="98" fill="url(#bot-glow)" />

      {/* Ground Shadow */}
      <ellipse cx="130" cy="254" rx="58" ry="12" fill="url(#bot-shadow-grad)" className="bot-shadow" />

      {/* Bot Body */}
      <g className={reactClass}>
        {agentId === "reply_guy" && (
          <g className="bot-listen">
            <ellipse cx="52" cy="92" rx="18" ry="26" fill="url(#bot-accent)" />
            <ellipse cx="48" cy="92" rx="10" ry="16" fill="url(#bot-visor)" />
            <ellipse cx="208" cy="92" rx="18" ry="26" fill="url(#bot-accent)" />
            <ellipse cx="212" cy="92" rx="10" ry="16" fill="url(#bot-visor)" />
            <path d="M56 76 C66 24, 194 24, 204 76" stroke="url(#bot-accent)" strokeWidth="10" strokeLinecap="round" fill="none" />
            <path d="M68 62 C86 30, 174 30, 192 62" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.55" />
            <rect x="68" y="48" width="124" height="90" rx="45" fill="url(#bot-shell)" />
            <path d="M90 56 C114 49, 146 49, 170 56" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.9" />
            <rect x="82" y="66" width="96" height="54" rx="27" fill="url(#bot-visor)" />
            <g style={{ transition: "transform 90ms ease-out", transform: eyeTransform }}>
              <g className="bot-blink">
                <circle cx="108" cy="93" r="10" fill={profile.accent} />
                <circle cx="152" cy="93" r="10" fill={profile.accent} />
                <circle cx="105" cy="89" r="3.2" fill="#FFFFFF" opacity="0.92" />
                <circle cx="149" cy="89" r="3.2" fill="#FFFFFF" opacity="0.92" />
              </g>
            </g>
            <path d="M56 106 Q72 128 106 124" stroke="url(#bot-shell-dark)" strokeWidth="5" strokeLinecap="round" fill="none" />
            <circle cx="110" cy="124" r="5.5" fill="url(#bot-accent)" className="bot-pulse" />
            <rect x="86" y="144" width="88" height="74" rx="30" fill="url(#bot-shell)" />
            <rect x="102" y="158" width="56" height="40" rx="14" fill="url(#bot-visor)" />
            <rect x="114" y="168" width="7" height="22" rx="3.5" fill={profile.accent} className="eq-bar-1" />
            <rect x="126.5" y="164" width="7" height="26" rx="3.5" fill="#FFFFFF" opacity="0.92" className="eq-bar-2" />
            <rect x="139" y="168" width="7" height="22" rx="3.5" fill={profile.accent} className="eq-bar-3" />
            <circle cx="62" cy="176" r="13" fill="url(#bot-shell)" />
            <circle cx="62" cy="176" r="6" fill="url(#bot-accent)" />
            <circle cx="198" cy="176" r="13" fill="url(#bot-shell)" />
            <circle cx="198" cy="176" r="6" fill="url(#bot-accent)" />
            <ellipse cx="130" cy="234" rx="40" ry="8" stroke="url(#bot-accent)" strokeWidth="6" fill="none" className="bot-pulse" />
          </g>
        )}

        {agentId === "curator" && (
          <g className="bot-float">
            <g className="bot-crown">
              <path d="M98 34 L108 18 L130 28 L152 18 L162 34 Z" fill="url(#bot-accent)" />
              <circle cx="108" cy="15" r="4" fill="#FFFFFF" opacity="0.9" />
              <circle cx="130" cy="12" r="5" fill={profile.accent} />
              <circle cx="152" cy="15" r="4" fill="#FFFFFF" opacity="0.9" />
            </g>
            <g className="bot-orbit-1">
              <circle cx="46" cy="118" r="9" fill="url(#bot-accent)" />
              <circle cx="43" cy="115" r="3" fill="#FFFFFF" opacity="0.8" />
            </g>
            <g className="bot-orbit-2">
              <circle cx="214" cy="118" r="9" fill="url(#bot-accent)" />
              <circle cx="211" cy="115" r="3" fill="#FFFFFF" opacity="0.8" />
            </g>
            <rect x="66" y="44" width="128" height="92" rx="34" fill="url(#bot-shell)" />
            <path d="M90 53 C114 47, 146 47, 170 53" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.9" />
            <rect x="80" y="60" width="100" height="60" rx="22" fill="url(#bot-visor)" />
            <g style={{ transition: "transform 90ms ease-out", transform: eyeTransform }}>
              <g className="bot-blink">
                <circle cx="108" cy="90" r="13" fill="none" stroke={profile.accent} strokeWidth="3.5" />
                <circle cx="108" cy="90" r="6" fill={profile.accent} />
                <circle cx="152" cy="90" r="13" fill="none" stroke={profile.accent} strokeWidth="3.5" />
                <circle cx="152" cy="90" r="6" fill={profile.accent} />
                <circle cx="105" cy="86" r="2.5" fill="#FFFFFF" />
                <circle cx="149" cy="86" r="2.5" fill="#FFFFFF" />
              </g>
            </g>
            <rect x="106" y="134" width="48" height="12" rx="6" fill="url(#bot-accent)" />
            <path d="M84 146 L176 146 L166 226 C164 236, 96 236, 94 226 Z" fill="url(#bot-shell)" />
            <path d="M96 154 L164 154" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
            <polygon points="130,162 148,182 130,202 112,182" fill="url(#bot-visor)" />
            <polygon points="130,169 141,182 130,195 119,182" fill="url(#bot-accent)" className="bot-pulse" />
            <circle cx="130" cy="182" r="4" fill="#FFFFFF" opacity="0.9" />
          </g>
        )}

        {agentId === "scout" && (
          <g className="bot-float">
            <g className="bot-radar">
              <rect x="127" y="28" width="6" height="18" rx="3" fill="url(#bot-shell-dark)" />
              <path d="M106 28 Q130 12 154 28 Z" fill="url(#bot-accent)" />
              <circle cx="130" cy="18" r="4.5" fill="#FFFFFF" opacity="0.9" />
            </g>
            <g>
              <rect x="44" y="138" width="22" height="44" rx="11" fill="url(#bot-shell-dark)" />
              <path d="M48 182 L62 182 L55 208 Z" fill={profile.accent} className="bot-thruster" />
              <rect x="194" y="138" width="22" height="44" rx="11" fill="url(#bot-shell-dark)" />
              <path d="M198 182 L212 182 L205 208 Z" fill={profile.accent} className="bot-thruster" />
            </g>
            <circle cx="130" cy="128" r="76" fill="url(#bot-shell)" />
            <path d="M84 74 C108 58, 152 58, 176 74" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" fill="none" opacity="0.9" />
            <rect x="66" y="88" width="128" height="48" rx="24" fill="url(#bot-visor)" />
            <rect x="122" y="92" width="16" height="40" rx="8" fill={profile.accent} opacity="0.28" className="bot-scan-beam" />
            <g style={{ transition: "transform 90ms ease-out", transform: eyeTransform }}>
              <g className="bot-blink">
                <circle cx="96" cy="112" r="8" fill={profile.accent} />
                <circle cx="130" cy="112" r="11" fill={profile.accent} />
                <circle cx="164" cy="112" r="8" fill={profile.accent} />
                <circle cx="127" cy="108" r="3.5" fill="#FFFFFF" opacity="0.95" />
              </g>
            </g>
            <rect x="84" y="156" width="92" height="24" rx="12" fill="url(#bot-accent)" />
            <circle cx="130" cy="168" r="7" fill="#FFFFFF" opacity="0.9" className="bot-pulse" />
            <path d="M102 200 L158 200 L146 226 C142 232, 118 232, 114 226 Z" fill="url(#bot-shell-dark)" />
          </g>
        )}

        {agentId === "postman" && (
          <g className="bot-float">
            <path d="M68 148 L28 122 L40 164 L74 176 Z" fill="url(#bot-accent)" className="bot-wing-l" />
            <path d="M192 148 L232 122 L220 164 L186 176 Z" fill="url(#bot-accent)" className="bot-wing-r" />
            <path d="M116 42 L130 20 L144 42 Z" fill="url(#bot-accent)" />
            <rect x="68" y="44" width="124" height="88" rx="38" fill="url(#bot-shell)" />
            <path d="M90 52 C114 46, 146 46, 170 52" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.9" />
            <rect x="80" y="64" width="100" height="52" rx="22" fill="url(#bot-visor)" />
            <g style={{ transition: "transform 90ms ease-out", transform: eyeTransform }}>
              <g className="bot-blink">
                <rect x="98" y="82" width="22" height="16" rx="8" fill={profile.accent} />
                <rect x="140" y="82" width="22" height="16" rx="8" fill={profile.accent} />
                <circle cx="105" cy="87" r="2.8" fill="#FFFFFF" opacity="0.92" />
                <circle cx="147" cy="87" r="2.8" fill="#FFFFFF" opacity="0.92" />
              </g>
            </g>
            <rect x="76" y="138" width="108" height="84" rx="28" fill="url(#bot-shell)" />
            <rect x="96" y="154" width="68" height="48" rx="14" fill="url(#bot-visor)" />
            <rect x="106" y="164" width="48" height="30" rx="6" fill="url(#bot-accent)" className="bot-pulse" />
            <path d="M108 166 L130 182 L152 166" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M96 222 L116 222 L106 244 Z" fill={profile.accent} className="bot-thruster" />
            <path d="M144 222 L164 222 L154 244 Z" fill={profile.accent} className="bot-thruster" />
          </g>
        )}

        {agentId !== "reply_guy" &&
          agentId !== "curator" &&
          agentId !== "scout" &&
          agentId !== "postman" && (
            <g className="bot-float">
              <rect x="127" y="24" width="6" height="22" rx="3" fill="url(#bot-shell-dark)" />
              <circle cx="130" cy="20" r="9" fill="url(#bot-accent)" className="bot-pulse" />
              <circle cx="127" cy="17" r="3" fill="#FFFFFF" opacity="0.7" />
              <g>
                <rect x="50" y="148" width="22" height="50" rx="11" transform="rotate(14 61 173)" fill="url(#bot-shell-dark)" />
                <circle cx="63" cy="154" r="9" fill="url(#bot-accent)" />
                <circle cx="60" cy="151" r="3" fill="#FFFFFF" opacity="0.55" />
              </g>
              <g className="bot-wave">
                <rect x="188" y="132" width="22" height="50" rx="11" transform="rotate(-28 199 157)" fill="url(#bot-shell)" />
                <circle cx="194" cy="154" r="9" fill="url(#bot-accent)" />
                <circle cx="191" cy="151" r="3" fill="#FFFFFF" opacity="0.55" />
              </g>
              <rect x="80" y="142" width="100" height="84" rx="34" fill="url(#bot-shell)" />
              <path d="M96 150 C118 144, 142 144, 164 150" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.85" />
              <rect x="98" y="160" width="64" height="44" rx="18" fill="url(#bot-visor)" />
              <circle cx="130" cy="182" r="11" fill="url(#bot-accent)" className="bot-pulse" />
              <circle cx="130" cy="182" r="5" fill="#FFFFFF" opacity="0.85" />
              <path d="M104 222 L156 222 L148 234 C146 237, 114 237, 112 234 Z" fill="url(#bot-accent)" opacity="0.9" />
              <rect x="108" y="132" width="44" height="14" rx="7" fill="url(#bot-accent)" />
              <rect x="54" y="74" width="16" height="36" rx="8" fill="url(#bot-accent)" />
              <rect x="190" y="74" width="16" height="36" rx="8" fill="url(#bot-accent)" />
              <circle cx="59" cy="84" r="2.5" fill="#FFFFFF" opacity="0.65" />
              <circle cx="195" cy="84" r="2.5" fill="#FFFFFF" opacity="0.65" />
              <rect x="64" y="42" width="132" height="96" rx="44" fill="url(#bot-shell)" />
              <path d="M88 52 C112 45, 148 45, 172 52" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.9" />
              <rect x="78" y="60" width="104" height="62" rx="28" fill="url(#bot-visor)" />
              <path d="M90 70 C110 64, 140 64, 162 70" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.22" />
              <g style={{ transition: "transform 90ms ease-out", transform: eyeTransform }}>
                <g className="bot-blink">
                  <rect x="98" y="80" width="18" height="24" rx="9" fill={profile.accent} />
                  <rect x="144" y="80" width="18" height="24" rx="9" fill={profile.accent} />
                  <circle cx="104" cy="87" r="3.2" fill="#FFFFFF" opacity="0.92" />
                  <circle cx="150" cy="87" r="3.2" fill="#FFFFFF" opacity="0.92" />
                </g>
              </g>
            </g>
          )}
      </g>
    </svg>
  );
}
