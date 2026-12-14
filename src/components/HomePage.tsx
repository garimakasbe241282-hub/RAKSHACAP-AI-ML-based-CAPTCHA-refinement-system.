import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { AppPage } from '../types.ts';

interface HomePageProps {
  onNavigate: (page: AppPage) => void;
  datasetNote: string;
}

const HERO_IMAGE = '/src/assets/images/hero_cyber_gateway_1795670134798.jpg';

export function HomePage({ onNavigate, datasetNote }: HomePageProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="bg-gradient-to-b from-[#F7F3FF]/70 via-[#FDFBFF] to-[#FFF7F2]/60">
      {/* Split Hero Section */}
      <section className="mx-auto max-w-7xl px-4 pt-10 pb-12 sm:px-6 lg:px-8 lg:pt-14 lg:pb-16">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#5B43D6]">
                Raksha Cap – AI-Based Refinement System
              </p>
              <h1
                className="mt-4 font-bold tracking-tight text-[#1E1830] text-balance"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.35rem)', lineHeight: 1.12 }}
              >
                Adaptive bot protection calibrated to real interaction behaviour.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#524968]">
                Instead of forcing every visitor through identical visual puzzles, Raksha Cap
                evaluates pointer velocity, path curvature, click cadence, and non-sensitive timing
                intervals with a Random Forest classifier to select the right verification tier.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('verify')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#5B43D6] px-6 py-3 text-sm font-semibold text-white hover:bg-[#4932BD] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B43D6]"
              >
                <span>Start Live Verification</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('account')}
                className="rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-5 py-3 text-sm font-medium text-[#3A2419] hover:bg-[#FFE9DB] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In or Register
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] w-full overflow-hidden rounded-xl border border-[#E5DCFA] bg-[#1F1933]">
              {!imgFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt="Modern architectural security gateway lobby representing adaptive access control"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#231B3B] via-[#312456] to-[#4A2E3A] p-8 text-center text-white">
                  <ShieldCheck className="h-12 w-12 text-[#D5C7FF]" />
                  <p className="mt-4 text-sm font-medium text-[#F2ECFF]">
                    Adaptive Verification Gateway
                  </p>
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#1B1430]/75 via-[#1B1430]/15 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 text-xs text-[#F7F3FF] flex flex-wrap items-center gap-2">
                <span>Behavioural Telemetry</span>
                <span aria-hidden="true">·</span>
                <span>Random Forest Scoring</span>
                <span aria-hidden="true">·</span>
                <span>Single-Use Token Issuance</span>
              </div>
            </div>
          </div>
        </div>

        {/* Full-width 4-column summary strip alternating soft lavender & soft peach tints */}
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 border-t border-[#E8DFF9] pt-8">
          <div className="rounded-xl border border-[#E5DCFA] bg-[#F6F2FF] p-5">
            <p className="text-xs font-medium text-[#5B43D6]">Low Risk (0.00–0.30)</p>
            <p className="mt-1.5 text-base font-semibold text-[#1E1830]">Lightweight Check</p>
            <p className="mt-1 text-sm text-[#524968]">
              Natural human cadence receives either instant pass or quick arithmetic verification.
            </p>
          </div>
          <div className="rounded-xl border border-[#F5D8C6] bg-[#FFF5EE] p-5">
            <p className="text-xs font-medium text-[#B84F27]">Medium Risk (0.31–0.70)</p>
            <p className="mt-1.5 text-base font-semibold text-[#1E1830]">3×3 Image Grid</p>
            <p className="mt-1 text-sm text-[#524968]">
              Borderline sessions complete dynamic object recognition across shuffled image tiles.
            </p>
          </div>
          <div className="rounded-xl border border-[#E5DCFA] bg-[#F6F2FF] p-5">
            <p className="text-xs font-medium text-[#5B43D6]">High Risk (0.71–1.00)</p>
            <p className="mt-1.5 text-base font-semibold text-[#1E1830]">Interactive Alignment</p>
            <p className="mt-1 text-sm text-[#524968]">
              Bot-like trajectories trigger angular emblem alignment plus a confirmation check.
            </p>
          </div>
          <div className="rounded-xl border border-[#F5D8C6] bg-[#FFF5EE] p-5">
            <p className="text-xs font-medium text-[#B84F27]">Privacy &amp; Accessibility</p>
            <p className="mt-1.5 text-base font-semibold text-[#1E1830]">Timing-Only Signals</p>
            <p className="mt-1 text-sm text-[#524968]">
              Never records typed text or passwords, and provides keyboard-accessible alternatives.
            </p>
          </div>
        </div>
      </section>

      {/* Deep Plum Architectural Band: How It Works */}
      <section className="bg-[#1F1933] text-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl text-balance">
              How risk-adaptive verification operates end to end
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#D7CEEC]">
              Every security-critical decision executes on the server with signed single-use
              challenges, replay protection, and SQLite audit logging.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3 border-t border-[#362C57] pt-10">
            <div>
              <p className="font-mono text-xs text-[#C4B5FD]">01. Behavioural Telemetry</p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Non-intrusive interaction capture
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#D7CEEC]">
                The browser records pointer coordinates, speed variance, path linearity, click
                intervals, and anonymous keystroke timing deltas while strictly excluding password
                fields.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs text-[#FDBA9B]">02. Random Forest Classification</p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Server-side risk score estimation
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#D7CEEC]">
                A 25-tree Random Forest ensemble evaluates extracted features on the backend,
                producing a normalized risk score from 0.00 to 1.00 against administrator-defined
                thresholds.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs text-[#C4B5FD]">03. Adaptive Challenge &amp; Audit</p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Single-use cryptographic verification
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#D7CEEC]">
                Answers are verified via constant-time HMAC checks inside atomic database
                transactions that block replay attacks, with aggregated analytics surfaced in the
                Admin Console.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E8DFF9] bg-[#FAF7FF] py-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 text-xs text-[#5E5475] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p className="font-medium text-[#1E1830]">
            Raksha Cap – AI-Based Refinement System
          </p>
          <p>{datasetNote}</p>
        </div>
      </footer>
    </div>
  );
}
