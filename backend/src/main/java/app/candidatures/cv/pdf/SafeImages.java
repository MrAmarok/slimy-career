package app.candidatures.cv.pdf;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Iterator;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/**
 * Lecture d'images envoyées par les utilisateurs sans risque de « bombe de décompression » : un PNG de quelques
 * Mo peut annoncer 25 000 × 25 000 pixels, soit près de 2 Go une fois décodé. Les dimensions sont lues dans
 * l'en-tête du fichier, et l'image n'est décodée que si elle reste raisonnable.
 */
public final class SafeImages {

    /** 25 millions de pixels (≈ 100 Mo décodés au pire) : bien au-delà d'une photo d'identité ou d'un appareil photo. */
    public static final long MAX_PIXELS = 25_000_000L;

    private SafeImages() {}

    public static boolean fits(long width, long height) {
        return width > 0 && height > 0 && width * height <= MAX_PIXELS;
    }

    /** Image décodée, ou null si le format est inconnu ou si l'image est trop grande. */
    public static BufferedImage read(byte[] bytes) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (in == null) {
                return null;
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                if (!fits(reader.getWidth(0), reader.getHeight(0))) {
                    return null;
                }
                return reader.read(0);
            } finally {
                reader.dispose();
            }
        }
    }
}
