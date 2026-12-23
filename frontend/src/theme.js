import { createTheme } from '@mantine/core';

// Shared Mantine theme for new screens (Task 2.6 onward): light "paper"
// surfaces, LoopTalk brand green primary, serif headings.
export const theme = createTheme({
  primaryColor: 'brand',
  primaryShade: 7,
  defaultRadius: 'md',
  black: '#1C1917',
  fontFamily:
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  headings: {
    fontFamily: '"Instrument Serif", Georgia, serif',
    fontWeight: '400',
    sizes: {
      h2: { fontSize: '2.25rem', lineHeight: '1.15' },
    },
  },
  colors: {
    brand: [
      '#F0FDF4',
      '#DCFCE7',
      '#BBF7D0',
      '#86EFAC',
      '#4ADE80',
      '#22C55E',
      '#16A34A',
      '#15803D',
      '#166534',
      '#14532D',
    ],
    ink: [
      '#F5F5F4',
      '#E7E5E4',
      '#D6D3D1',
      '#A8A29E',
      '#78716C',
      '#57534E',
      '#44403C',
      '#292524',
      '#1C1917',
      '#111111',
    ],
  },
  components: {
    InputWrapper: {
      styles: {
        label: { marginBottom: 8, fontWeight: 500 },
      },
    },
    Input: {
      classNames: { input: 'lt-input' },
    },
  },
});
