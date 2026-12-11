package app.candidatures.cv;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.Base64;
import java.util.Map;
import java.util.zip.CRC32;
import java.util.zip.DeflaterOutputStream;

import javax.imageio.ImageIO;

import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.graphics.color.PDDeviceRGB;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.junit.jupiter.api.Test;

import app.candidatures.cv.pdf.CvPdf;
import app.candidatures.cv.pdf.SafeImages;

/** Images géantes (« bombes de décompression ») : refusées sans être décodées. */
class ImageBombTest {

    /** En-tête PNG annonçant 30 000 × 30 000 pixels (≈ 2,7 Go décodés) : ne doit jamais être décodé. */
    private static byte[] giantPngHeader() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'});
        byte[] ihdr = ByteBuffer.allocate(13).putInt(30_000).putInt(30_000).put((byte) 8).put((byte) 2)
                .put((byte) 0).put((byte) 0).put((byte) 0).array();
        out.write(ByteBuffer.allocate(4).putInt(13).array());
        byte[] typed = ByteBuffer.allocate(17).put("IHDR".getBytes()).put(ihdr).array();
        out.write(typed);
        CRC32 crc = new CRC32();
        crc.update(typed);
        out.write(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
        return out.toByteArray();
    }

    private static BufferedImage square(int side) {
        BufferedImage image = new BufferedImage(side, side, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.ORANGE);
        g.fillRect(0, 0, side, side);
        g.dispose();
        return image;
    }

    @Test
    void safeImagesRejectsGiantImageAndReadsNormalOne() throws Exception {
        assertThat(SafeImages.read(giantPngHeader())).isNull();
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        ImageIO.write(square(300), "png", png);
        assertThat(SafeImages.read(png.toByteArray())).isNotNull();
    }

    @Test
    void cvPdfIgnoresGiantPhoto() throws Exception {
        String photo = "data:image/png;base64," + Base64.getEncoder().encodeToString(giantPngHeader());
        CvPdf.Result result = CvPdf.build(Map.of("photo", photo, "show_photo", true,
                "info", Map.of("first_name", "Test", "last_name", "Bombe")));
        assertThat(result.pdf()).isNotEmpty();
    }

    @Test
    void pdfImportSkipsGiantImageButKeepsPhoto() throws Exception {
        byte[] pdf;
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage();
            page.setResources(new PDResources());
            doc.addPage(page);
            ByteArrayOutputStream deflated = new ByteArrayOutputStream();
            try (DeflaterOutputStream z = new DeflaterOutputStream(deflated)) {
                z.write(new byte[1024]);
            }
            // image annoncée en 20 000 × 20 000 : l'ancien code la décodait entièrement (≈ 1,2 Go)
            PDImageXObject giant = new PDImageXObject(doc, new ByteArrayInputStream(deflated.toByteArray()),
                    COSName.FLATE_DECODE, 20_000, 20_000, 8, PDDeviceRGB.INSTANCE);
            page.getResources().add(giant);
            page.getResources().add(LosslessFactory.createFromImage(doc, square(2400)));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            pdf = out.toByteArray();
        }
        CvImport.Result result = CvImport.parsePdf(pdf);
        assertThat((String) result.cv().get("photo")).startsWith("data:image/jpeg;base64,");
    }
}
