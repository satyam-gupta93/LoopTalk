import { useEffect, useState } from 'react';
import { Box, Group, Image, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router-dom';

const SLIDES = [
  {
    src: 'https://images.unsplash.com/photo-1557426272-fc759fdf7a8d?auto=format&fit=crop&w=1200&q=80',
    alt: 'Team collaborating around a screen',
    title: 'Meetings without the setup.',
    description: "Share a link, and everyone's in the room. No downloads, no waiting.",
  },
  {
    src: 'https://images.unsplash.com/photo-1600880292203-757bb62b4baf?auto=format&fit=crop&w=1200&q=80',
    alt: 'Colleagues talking during a remote video call',
    title: 'Built for clear conversations.',
    description: 'Low-latency video and audio so remote teams stay in sync.',
  },
  {
    src: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
    alt: 'Team working together with laptops',
    title: 'One link for the whole team.',
    description: 'Start a room in seconds and keep your meeting history organized.',
  },
];

function MeetingPreview() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setActive((prev) => (prev + 1) % SLIDES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const slide = SLIDES[active];

  return (
    <Box pos="relative" h="100%" style={{ overflow: 'hidden', backgroundColor: '#0F172A' }}>
      {SLIDES.map((item, idx) => (
        <Box
          key={item.src}
          component="img"
          src={item.src}
          alt={item.alt}
          pos="absolute"
          inset={0}
          w="100%"
          h="100%"
          style={{
            objectFit: 'cover',
            opacity: idx === active ? 1 : 0,
            transition: 'opacity 500ms ease',
          }}
        />
      ))}

      {/* Subtle dark gradient behind text for readability */}
      <Box
        pos="absolute"
        left={0}
        right={0}
        bottom={0}
        px={48}
        pb={64}
        pt={140}
        style={{
          background:
            'linear-gradient(to top, rgba(2, 6, 23, 0.84) 0%, rgba(2, 6, 23, 0.45) 55%, rgba(2, 6, 23, 0) 100%)',
        }}
      >
        <Title order={2} c="#FFFFFF">{slide.title}</Title>
        <Text c="rgba(255, 255, 255, 0.88)" mt={10} maw={400}>
          {slide.description}
        </Text>

        {/* Slide indicators */}
        <Group gap={8} mt={24}>
          {SLIDES.map((item, idx) => (
            <Box
              key={item.title}
              component="button"
              type="button"
              aria-label={`Show slide ${idx + 1}`}
              onClick={() => setActive(idx)}
              style={{
                width: idx === active ? 28 : 8,
                height: 8,
                borderRadius: 999,
                border: 0,
                padding: 0,
                cursor: 'pointer',
                backgroundColor:
                  idx === active ? '#22C55E' : 'rgba(255, 255, 255, 0.45)',
                transition: 'width 250ms ease, background-color 250ms ease',
              }}
            />
          ))}
        </Group>
      </Box>
    </Box>
  );
}

// Split auth shell for Mantine screens: form on the left, slideable meeting
// photos on the right (hidden on small screens).
export default function AppScreen({ children, maxWidth = 360 }) {
  return (
    <SimpleGrid
      cols={{ base: 1, md: 2 }}
      spacing={0}
      mih="100vh"
      bg="#FAF9F6"
      c="#1C1917"
      ff="var(--mantine-font-family)"
      lh="var(--mantine-line-height)"
    >
      <Stack
        px={{ base: 24, md: 64 }}
        py={24}
        justify="space-between"
        gap={24}
        mih="100vh"
      >
        <Link to="/" aria-label="Loop Talk home" style={{ textDecoration: 'none' }}>
          <Group gap={10}>
            <Image src="/logo_2.svg" alt="" h={28} w="auto" />
            <Text fw={600} c="#1C1917">LoopTalk</Text>
          </Group>
        </Link>
        <Box w="100%" maw={maxWidth}>{children}</Box>
        <Text size="xs" c="#A8A29E">© {new Date().getFullYear()} LoopTalk</Text>
      </Stack>
      {/* Photo stays pinned at full viewport height while a tall form scrolls. */}
      <Box visibleFrom="md" pos="sticky" top={0} h="100vh" style={{ alignSelf: 'start' }}>
        <MeetingPreview />
      </Box>
    </SimpleGrid>
  );
}
