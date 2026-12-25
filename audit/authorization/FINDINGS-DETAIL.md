# Baseline source evidence

Baseline commit `16c74863af8d2d138eecf75cf20d86d6f613c35f`.

## Standalone renderer registry fallback

Built-in components can enumerate all registrations when navigation props are absent. See `src/react/page/Panel.tsx` at line 253.

## Elysia authorization advisories

The baseline resolves Elysia 1.4.30, predating upstream authorization fixes. See `bun.lock` at line 479.

## Registration isolation between applications

Module-level registration and rule maps are shared across applications. See `src/rack/registry.ts` at line 29.

## Scoped create replay key boundaries

A single separator combines resource, scope and key. See `src/rack/index.ts` at line 289.
