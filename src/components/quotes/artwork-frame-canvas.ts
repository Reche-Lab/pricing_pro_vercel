import { artworkImagePlacement, type ArtworkFrame } from "@/domain/artwork/framing";

export function drawArtworkFrame(context: CanvasRenderingContext2D, source: CanvasImageSource, sourceWidth: number, sourceHeight: number, width: number, height: number, frame: ArtworkFrame) {
  const placement = artworkImagePlacement(sourceWidth, sourceHeight, width, height, frame);
  if (frame.backgroundColor) {
    context.save(); context.fillStyle = frame.backgroundColor; context.fillRect(0, 0, width, height); context.restore();
  }
  context.save();
  context.translate(width / 2, height / 2);
  context.rotate(placement.rotationDegrees * Math.PI / 180);
  context.translate(-width / 2, -height / 2);
  context.drawImage(source, placement.x, placement.y, placement.width, placement.height);
  context.restore();
}
