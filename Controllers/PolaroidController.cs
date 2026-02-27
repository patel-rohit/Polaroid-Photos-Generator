using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using PdfSharpCore.Drawing;
using PdfSharpCore.Pdf;
using Polaroid_Photos_Generator.Models;

namespace Polaroid_Photos_Generator.Controllers;

public class PolaroidController : Controller
{
    private const double A4WidthMm = 210;
    private const double A4HeightMm = 297;

    [HttpGet]
    public IActionResult Index()
    {
        return View();
    }

    [HttpPost]
    [RequestSizeLimit(100_000_000)]
    public async Task<IActionResult> GeneratePdf([FromForm] List<IFormFile> files, [FromForm] string settingsJson)
    {
        if (files.Count == 0)
        {
            return BadRequest("No image files were provided.");
        }

        var request = JsonSerializer.Deserialize<PolaroidPdfRequest>(settingsJson, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        });

        if (request is null || request.Items.Count == 0)
        {
            return BadRequest("Invalid layout settings.");
        }

        var fileBytes = await ReadFilesAsync(files);
        var pdfBytes = BuildPdf(request, fileBytes);
        return File(pdfBytes, "application/pdf", "polaroid-a4.pdf");
    }

    private static async Task<Dictionary<int, byte[]>> ReadFilesAsync(IReadOnlyList<IFormFile> files)
    {
        var map = new Dictionary<int, byte[]>(files.Count);
        for (var i = 0; i < files.Count; i++)
        {
            await using var stream = new MemoryStream();
            await files[i].CopyToAsync(stream);
            map[i] = stream.ToArray();
        }

        return map;
    }

    private static byte[] BuildPdf(PolaroidPdfRequest request, IReadOnlyDictionary<int, byte[]> fileBytes)
    {
        using var document = new PdfDocument();
        var layout = request.Layout;
        var cardWidthMm = layout.CardWidthMm;
        var cardHeightMm = layout.CardHeightMm;
        var cardWidthPt = MmToPt(cardWidthMm);
        var cardHeightPt = MmToPt(cardHeightMm);
        var itemsPerPage = Math.Max(1, layout.Columns * layout.Rows);
        var totalPages = (int)Math.Ceiling(request.Items.Count / (double)itemsPerPage);

        var font = new XFont("Arial", 10, XFontStyle.Regular);

        for (var pageIndex = 0; pageIndex < totalPages; pageIndex++)
        {
            var page = document.AddPage();
            page.Width = XUnit.FromMillimeter(A4WidthMm);
            page.Height = XUnit.FromMillimeter(A4HeightMm);

            using var gfx = XGraphics.FromPdfPage(page);
            gfx.DrawRectangle(XBrushes.White, 0, 0, page.Width.Point, page.Height.Point);

            var start = pageIndex * itemsPerPage;
            var endExclusive = Math.Min(start + itemsPerPage, request.Items.Count);

            for (var i = start; i < endExclusive; i++)
            {
                var item = request.Items[i];
                if (!fileBytes.TryGetValue(item.FileIndex, out var imageBytes))
                {
                    continue;
                }

                var pageItemIndex = i - start;
                var row = pageItemIndex / layout.Columns;
                var col = pageItemIndex % layout.Columns;

                var cardXMm = layout.PaddingMm + col * (cardWidthMm + layout.GapMm);
                var cardYMm = layout.PaddingMm + row * (cardHeightMm + layout.GapMm);
                var cardX = MmToPt(cardXMm);
                var cardY = MmToPt(cardYMm);

                if (cardY + cardHeightPt > MmToPt(A4HeightMm - layout.PaddingMm))
                {
                    continue;
                }

                DrawPolaroidCard(gfx, font, imageBytes, item, cardX, cardY, cardWidthPt, cardHeightPt, layout);
            }
        }

        using var stream = new MemoryStream();
        document.Save(stream, false);
        return stream.ToArray();
    }

    private static void DrawPolaroidCard(
        XGraphics gfx,
        XFont font,
        byte[] imageBytes,
        PolaroidItemSettings item,
        double cardX,
        double cardY,
        double cardWidth,
        double cardHeight,
        PolaroidLayout layout)
    {
        var framePadding = MmToPt(layout.FramePaddingMm);
        var imageX = framePadding;
        var imageY = framePadding;
        var imageWidth = MmToPt(layout.ImageWidthMm);
        var imageHeight = MmToPt(layout.ImageHeightMm);
        var captionHeight = MmToPt(layout.CaptionSpaceMm - layout.FramePaddingMm);
        var cardRotation = layout.UseNaturalRotation ? item.CardRotationDegrees : 0;

        var state = gfx.Save();

        var centerX = cardX + (cardWidth / 2);
        var centerY = cardY + (cardHeight / 2);
        gfx.TranslateTransform(centerX, centerY);
        gfx.RotateTransform(cardRotation);
        gfx.TranslateTransform(-(cardWidth / 2), -(cardHeight / 2));

        gfx.DrawRectangle(XBrushes.White, 0, 0, cardWidth, cardHeight);
        var cutLinePen = new XPen(XColor.FromArgb(210, 210, 210), MmToPt(0.25));
        gfx.DrawRectangle(cutLinePen, 0, 0, cardWidth, cardHeight);

        var imageState = gfx.Save();
        gfx.IntersectClip(new XRect(imageX, imageY, imageWidth, imageHeight));

        using var imageStream = new MemoryStream(imageBytes);
        using var image = XImage.FromStream(() => imageStream);

        var sourceWidth = image.PointWidth;
        var sourceHeight = image.PointHeight;
        var fitScale = Math.Max(imageWidth / sourceWidth, imageHeight / sourceHeight);
        var zoom = Math.Clamp(item.Zoom, 1, 3);
        var drawWidth = sourceWidth * fitScale * zoom;
        var drawHeight = sourceHeight * fitScale * zoom;

        var maxOffsetX = Math.Max((drawWidth - imageWidth) / 2, 0);
        var maxOffsetY = Math.Max((drawHeight - imageHeight) / 2, 0);
        var offsetX = Math.Clamp(item.OffsetX, -1, 1) * maxOffsetX;
        var offsetY = Math.Clamp(item.OffsetY, -1, 1) * maxOffsetY;

        var imageCenterX = imageX + (imageWidth / 2) + offsetX;
        var imageCenterY = imageY + (imageHeight / 2) + offsetY;

        var imageTransform = gfx.Save();
        gfx.TranslateTransform(imageCenterX, imageCenterY);
        gfx.RotateTransform(item.ImageRotationDegrees);
        gfx.DrawImage(image, -(drawWidth / 2), -(drawHeight / 2), drawWidth, drawHeight);
        gfx.Restore(imageTransform);
        gfx.Restore(imageState);

        var captionY = imageY + imageHeight;
        gfx.DrawString(
            item.Caption ?? string.Empty,
            font,
            XBrushes.DimGray,
            new XRect(framePadding, captionY, cardWidth - (2 * framePadding), captionHeight),
            XStringFormats.Center);

        gfx.Restore(state);
    }

    private static double MmToPt(double mm)
    {
        return (mm / 25.4) * 72;
    }
}
