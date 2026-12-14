# Raksha Cap – AI-Based Refinement System

Raksha Cap is an adaptive human verification web application that analyzes non-sensitive interaction timings with a Random Forest classifier to assign a risk tier (`Low`, `Medium`, `High`) and dynamically dispatch an appropriate verification challenge.

## Architecture

- **Frontend (`src/`)**: React + TypeScript + Tailwind CSS + Chart.js (`chart.js`)
- **Backend (`server.ts`, `server/security.ts`)**: Express server with scrypt password hashing, in-memory Bearer + SQLite-backed session tokens, CSRF validation, sliding-window rate limiting, and atomic replay-attack prevention
- **Database (`database/database.ts`)**: SQLite (`better-sqlite3`) storing `users`, `user_sessions`, `behavioural_features`, `risk_predictions`, `captcha_challenges`, `verification_records`, and `system_settings`
- **Machine Learning (`ml/featureExtraction.ts`, `ml/randomForest.ts`)**: 25-tree CART Random Forest classifier running in **demonstration mode** trained on synthetic behavioural telemetry (`ml/dataset.csv`)
- **Adaptive Challenges (`captcha/arithmetic.ts`, `captcha/imageCaptcha.ts`, `captcha/puzzle.ts`)**:
  - **Low Risk (0.00–0.30)**: Simple Arithmetic CAPTCHA or automatic pass (configurable by admin)
  - **Medium Risk (0.31–0.70)**: 3×3 Image Grid CAPTCHA with shuffled single-use tile identifiers
  - **High Risk (0.71–1.00)**: Interactive Geometric Emblem Alignment + Confirmation Check
  - **Accessible Alternative**: Keyboard-only evaluation mode and screen-reader-friendly logic challenge

## Setup & Execution

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional environment configuration (`.env`):
   - `ADMIN_PASSCODE` (optional): When set, required when claiming or registering an administrator account via the Admin Setup tab. When unset, the first user to complete **Admin Setup** claims the administrator role, after which the route locks.
3. Start development server (port 3000):
   ```bash
   npm run dev
   ```
4. Build and run production bundle:
   ```bash
   npm run build
   npm start
   ```
