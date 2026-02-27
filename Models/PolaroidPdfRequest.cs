namespace Polaroid_Photos_Generator.Models;

public class PolaroidPdfRequest
{
    public required List<PolaroidItemSettings> Items { get; set; } = [];
    public required PolaroidLayout Layout { get; set; } = new();
}

public class PolaroidItemSettings
{
    public int FileIndex { get; set; }
    public string? Caption { get; set; }
    public double Zoom { get; set; } = 1;
    public double OffsetX { get; set; }
    public double OffsetY { get; set; }
    public double ImageRotationDegrees { get; set; }
    public double CardRotationDegrees { get; set; }
}

public class PolaroidLayout
{
    public int Columns { get; set; }
    public int Rows { get; set; }
    public double CardWidthMm { get; set; }
    public double CardHeightMm { get; set; }
    public double ImageWidthMm { get; set; }
    public double ImageHeightMm { get; set; }
    public double PaddingMm { get; set; }
    public double GapMm { get; set; }
    public double FramePaddingMm { get; set; }
    public double CaptionSpaceMm { get; set; }
    public bool UseNaturalRotation { get; set; }
}
