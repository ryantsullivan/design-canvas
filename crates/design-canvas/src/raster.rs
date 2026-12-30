//! PNG pictures as their pixels and back.

use std::io::Cursor;

/// The pixels of a picture, four bytes each, and how many there are across and down.
pub(crate) struct Raster {
    pub rgba: Vec<u8>,
    pub width: usize,
    pub height: usize,
}

impl Raster {
    pub(crate) fn read(png: &[u8]) -> Result<Self, String> {
        let mut decoder = png::Decoder::new(Cursor::new(png));
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
        let mut buffer = vec![0; reader.output_buffer_size().ok_or("The picture is too large.")?];
        let info = reader.next_frame(&mut buffer).map_err(|e| e.to_string())?;
        buffer.truncate(info.buffer_size());
        let rgba = match info.color_type {
            png::ColorType::Rgba => buffer,
            png::ColorType::Rgb => {
                buffer.as_chunks::<3>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect()
            }
            png::ColorType::GrayscaleAlpha => {
                buffer.as_chunks::<2>().0.iter().flat_map(|p| [p[0], p[0], p[0], p[1]]).collect()
            }
            _ => buffer.iter().flat_map(|p| [*p, *p, *p, 255]).collect(),
        };
        Ok(Self { rgba, width: info.width as usize, height: info.height as usize })
    }

    /// The color of its top left corner.
    pub(crate) fn corner(&self) -> [u8; 4] {
        self.rgba.first_chunk().copied().unwrap_or_default()
    }

    pub(crate) fn png(&self) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, self.width as u32, self.height as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let written = encoder.write_header().and_then(|mut w| w.write_image_data(&self.rgba));
        written.map_err(|e| e.to_string())?;
        Ok(out)
    }

    /// A part of it, as far as there is any there.
    pub(crate) fn part(&self, left: usize, top: usize, width: usize, height: usize) -> Self {
        let (left, top) = (left.min(self.width), top.min(self.height));
        let (width, height) = (width.min(self.width - left), height.min(self.height - top));
        let rows = (top..top + height).map(|row| (row * self.width + left) * 4);
        let rgba = rows.flat_map(|at| &self.rgba[at..][..width * 4]).copied().collect();
        Self { rgba, width, height }
    }

    /// The same picture in a room of this size: in the middle where there is room to spare, and without
    /// its right side or its foot where there is too little. `around` is the color of the room to spare.
    pub(crate) fn within(&self, width: usize, height: usize, around: [u8; 4]) -> Self {
        let mut rgba = around.repeat(width * height);
        let (across, down) = (self.width.min(width), self.height.min(height));
        let (left, top) = ((width - across) / 2, (height - down) / 2);
        for row in 0..down {
            let from = &self.rgba[row * self.width * 4..][..across * 4];
            rgba[((top + row) * width + left) * 4..][..across * 4].copy_from_slice(from);
        }
        Self { rgba, width, height }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_put_in_the_middle_of_its_room_and_a_long_one_keeps_its_top() {
        let tall = Raster { rgba: [[1; 4], [2; 4], [3; 4]].concat(), width: 1, height: 3 };
        let framed = tall.within(3, 2, [9; 4]);
        let pixels: Vec<u8> = framed.rgba.iter().step_by(4).copied().collect();
        assert_eq!(pixels, [9, 1, 9, 9, 2, 9]);
        let part = framed.part(1, 1, 9, 9);
        assert_eq!((part.width, part.height, part.rgba[0]), (2, 1, 2));
        let again = Raster::read(&framed.png().unwrap()).unwrap();
        assert_eq!((again.rgba, again.width, again.height), (framed.rgba, 3, 2));
    }
}
