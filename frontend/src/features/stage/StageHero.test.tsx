import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StageHero } from './StageHero';

// The WebGL scene itself cannot run in jsdom; only the choice between it and the still is tested.
vi.mock('./TicketScene', () => ({ default: () => <div data-testid="stage-live" /> }));

function browser({ webgl, reducedMotion, wide }: Record<string, boolean>) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue((webgl ? {} : null) as never);
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query.includes('reduce') ? reducedMotion : query.includes('min-width') && wide,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('StageHero', () => {
  it('plays the 3D scene on wide screens with WebGL and full motion', async () => {
    browser({ webgl: true, reducedMotion: false, wide: true });
    render(<StageHero />);

    expect(await screen.findByTestId('stage-live')).toBeInTheDocument();
  });

  it.each([
    ['without WebGL', { webgl: false, reducedMotion: false, wide: true }],
    ['when the visitor prefers reduced motion', { webgl: true, reducedMotion: true, wide: true }],
    ['on narrow screens', { webgl: true, reducedMotion: false, wide: false }],
  ])('shows a still illustration %s', (_case, settings) => {
    browser(settings);
    render(<StageHero />);

    expect(screen.getByTestId('stage-still')).toBeInTheDocument();
    expect(screen.queryByTestId('stage-live')).not.toBeInTheDocument();
  });

  it('is decorative: hidden from assistive technology', () => {
    browser({ webgl: false, reducedMotion: false, wide: true });
    const { container } = render(<StageHero />);

    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
});
