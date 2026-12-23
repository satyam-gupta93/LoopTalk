import { useEffect, useRef, useState } from 'react';
import { Box, Button, Group, Modal, Slider, Stack, Text } from '@mantine/core';

const PREVIEW_SIZE = 240;
const OUTPUT_SIZE = 256;

// Square image cropper using native Canvas + drag-to-pan + zoom slider (Task 4.2).
export default function AvatarCropModal({ opened, imageSrc, onClose, onSave, isSaving }) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [imgSize, setImgSize] = useState({ width: 0, height: 0 });
  const imgRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setImgSize({ width: 0, height: 0 });
  }, [imageSrc]);

  // Base scale fills the 240x240 square without leaving empty corners.
  const baseScale =
    imgSize.width && imgSize.height
      ? Math.max(PREVIEW_SIZE / imgSize.width, PREVIEW_SIZE / imgSize.height)
      : 1;
  const displayWidth = imgSize.width * baseScale * zoom;
  const displayHeight = imgSize.height * baseScale * zoom;

  const clampOffset = (x, y, nextZoom = zoom) => {
    const w = imgSize.width * baseScale * nextZoom;
    const h = imgSize.height * baseScale * nextZoom;
    const maxX = Math.max(0, (w - PREVIEW_SIZE) / 2);
    const maxY = Math.max(0, (h - PREVIEW_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const handlePointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (event) => {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.originX + dx, dragRef.current.originY + dy));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleZoomChange = (nextZoom) => {
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
  };

  const handleSaveCrop = () => {
    const img = imgRef.current;
    if (!img || !imgSize.width || !imgSize.height) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');

    const ratio = OUTPUT_SIZE / PREVIEW_SIZE;
    const drawW = displayWidth * ratio;
    const drawH = displayHeight * ratio;
    const drawX = (OUTPUT_SIZE - drawW) / 2 + offset.x * ratio;
    const drawY = (OUTPUT_SIZE - drawH) / 2 + offset.y * ratio;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    // Prefer WebP for small file size, falling back to JPEG if unsupported.
    let dataUrl = canvas.toDataURL('image/webp', 0.85);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }
    onSave(dataUrl);
  };

  return (
    <Modal
      opened={opened}
      onClose={isSaving ? () => {} : onClose}
      title="Crop profile picture"
      centered
      radius="md"
      size="sm"
    >
      <Stack gap="md">
        <Text size="xs" c="#78716C">
          Drag to reposition and use the slider to zoom.
        </Text>

        <Box
          mx="auto"
          pos="relative"
          w={PREVIEW_SIZE}
          h={PREVIEW_SIZE}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            borderRadius: 16,
            overflow: 'hidden',
            backgroundColor: '#1C1917',
            cursor: 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          {imageSrc && (
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                setImgSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: displayWidth || PREVIEW_SIZE,
                height: displayHeight || PREVIEW_SIZE,
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                pointerEvents: 'none',
                maxWidth: 'none',
              }}
            />
          )}
          {/* Subtle circular guide */}
          <Box
            pos="absolute"
            inset={0}
            style={{
              borderRadius: '50%',
              boxShadow: '0 0 0 999px rgba(0, 0, 0, 0.35)',
              border: '1.5px solid rgba(255, 255, 255, 0.75)',
              pointerEvents: 'none',
            }}
          />
        </Box>

        <Stack gap={4}>
          <Text size="xs" fw={500} c="#57534E">
            Zoom
          </Text>
          <Slider
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={handleZoomChange}
            disabled={isSaving}
          />
        </Stack>

        <Group justify="flex-end" gap="sm" mt={4}>
          <Button
            variant="subtle"
            color="gray"
            radius="xl"
            onClick={onClose}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button
            radius="xl"
            loading={isSaving}
            onClick={handleSaveCrop}
            disabled={!imgSize.width}
          >
            Save picture
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
