import math
from PIL import Image, ImageDraw, ImageFilter

def create_ultron_icon(size=512):
    # Render at high resolution (1024x1024) and downscale with Lanczos for super-sampling
    scale = 1024
    im = Image.new("RGBA", (scale, scale), (0, 0, 0, 0))
    
    # Glow layer
    glow = Image.new("RGBA", (scale, scale), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(glow)
    
    # Main draw layer
    draw = ImageDraw.Draw(im)
    
    # Squircle dimensions
    margin = 48
    r = 220
    box = [margin, margin, scale - margin, scale - margin]
    
    # 1. Outer Neon Glow behind badge
    g_draw.rounded_rectangle(box, radius=r, fill=(255, 30, 60, 140))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=36))
    im = Image.alpha_composite(glow, im)
    draw = ImageDraw.Draw(im)
    
    # 2. Main Badge Base (Obsidian cyber metallic background)
    draw.rounded_rectangle(box, radius=r, fill=(10, 11, 20, 255))
    
    # 3. Inner Radial Ambient Lighting (subtle crimson backlight)
    ambient = Image.new("RGBA", (scale, scale), (0, 0, 0, 0))
    a_draw = ImageDraw.Draw(ambient)
    a_draw.ellipse([scale*0.2, scale*0.2, scale*0.8, scale*0.8], fill=(220, 20, 50, 45))
    ambient = ambient.filter(ImageFilter.GaussianBlur(radius=70))
    im = Image.alpha_composite(im, ambient)
    draw = ImageDraw.Draw(im)
    
    # 4. Badge Neon Border
    draw.rounded_rectangle(box, radius=r, outline=(255, 40, 70, 255), width=20)
    # Inner border line
    inner_box = [margin + 18, margin + 18, scale - margin - 18, scale - margin - 18]
    draw.rounded_rectangle(inner_box, radius=r - 14, outline=(180, 20, 40, 120), width=6)
    
    # 5. Stylized Ultron "U" Cyber Emblem
    # Points defining the sharp angular futuristic "U"
    cx = scale // 2
    
    # Left Prong / Arm
    left_arm = [
        (260, 200),  # top inner cut
        (350, 200),  # top outer cut
        (350, 620),  # outer left mid
        (cx, 800),   # bottom point
        (cx, 710),   # bottom inner curve
        (260, 560),  # inner left mid
    ]
    # Right Prong / Arm
    right_arm = [
        (scale - 260, 200),
        (scale - 350, 200),
        (scale - 350, 620),
        (cx, 800),
        (cx, 710),
        (scale - 260, 560),
    ]
    
    # Draw glowing emblem shadow
    emblem_glow = Image.new("RGBA", (scale, scale), (0, 0, 0, 0))
    eg_draw = ImageDraw.Draw(emblem_glow)
    eg_draw.polygon(left_arm, fill=(255, 30, 60, 180))
    eg_draw.polygon(right_arm, fill=(255, 30, 60, 180))
    emblem_glow = emblem_glow.filter(ImageFilter.GaussianBlur(radius=24))
    im = Image.alpha_composite(im, emblem_glow)
    draw = ImageDraw.Draw(im)
    
    # Draw crisp arms
    draw.polygon(left_arm, fill=(255, 42, 68, 255))
    draw.polygon(right_arm, fill=(255, 42, 68, 255))
    
    # Arm inner highlights (metallic bevel)
    draw.line([(350, 200), (350, 620), (cx, 800)], fill=(255, 120, 140, 255), width=8)
    draw.line([(scale - 350, 200), (scale - 350, 620), (cx, 800)], fill=(255, 120, 140, 255), width=8)
    
    # 6. Central Hexagonal Core & Eye
    hex_r = 110
    core_cy = 430
    hex_pts = []
    for i in range(6):
        ang = math.radians(60 * i + 30)
        hex_pts.append((cx + hex_r * math.cos(ang), core_cy + hex_r * math.sin(ang)))
    
    # Hexagon outer glow
    core_glow = Image.new("RGBA", (scale, scale), (0, 0, 0, 0))
    cg_draw = ImageDraw.Draw(core_glow)
    cg_draw.polygon(hex_pts, fill=(255, 20, 50, 200))
    core_glow = core_glow.filter(ImageFilter.GaussianBlur(radius=20))
    im = Image.alpha_composite(im, core_glow)
    draw = ImageDraw.Draw(im)
    
    # Hexagon dark plate
    draw.polygon(hex_pts, fill=(16, 18, 32, 255), outline=(255, 50, 80, 255))
    
    # 7. Radiant Center Eye (Piercing Ultron Eye)
    eye_r = 52
    draw.ellipse([cx - eye_r, core_cy - eye_r, cx + eye_r, core_cy + eye_r], fill=(255, 20, 50, 255))
    eye_mid = 30
    draw.ellipse([cx - eye_mid, core_cy - eye_mid, cx + eye_mid, core_cy + eye_mid], fill=(255, 110, 130, 255))
    eye_white = 14
    draw.ellipse([cx - eye_white, core_cy - eye_white, cx + eye_white, core_cy + eye_white], fill=(255, 255, 255, 255))
    
    # 8. Razor Laser Visor Slit
    slit_w = 210
    slit_h = 10
    draw.line([(cx - slit_w, core_cy), (cx + slit_w, core_cy)], fill=(255, 60, 90, 255), width=slit_h)
    draw.line([(cx - slit_w*0.6, core_cy), (cx + slit_w*0.6, core_cy)], fill=(255, 255, 255, 255), width=slit_h - 4)
    
    # 9. Top Cyber Notches
    draw.polygon([(cx - 30, margin + 4), (cx + 30, margin + 4), (cx + 15, margin + 26), (cx - 15, margin + 26)], fill=(255, 45, 75, 255))
    
    # Resample to target size with Lanczos
    return im.resize((size, size), Image.Resampling.LANCZOS)

def create_16x16_icon():
    # Dedicated high-clarity 16x16 icon designed for 16px toolbar display
    # High-contrast bold shapes: Dark rounded square + glowing bold cyber U + glowing core
    im = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    
    # Dark rounded base
    draw.rounded_rectangle([4, 4, 124, 124], radius=28, fill=(8, 9, 18, 255), outline=(255, 40, 70, 255), width=8)
    
    # Bold Cyber "U"
    u_pts = [
        (26, 26), (48, 26), (48, 80), (64, 98), (80, 80), (80, 26), (102, 26),
        (102, 86), (64, 116), (26, 86)
    ]
    draw.polygon(u_pts, fill=(255, 35, 65, 255))
    
    # Central white-hot eye
    draw.ellipse([54, 50, 74, 70], fill=(255, 20, 50, 255))
    draw.ellipse([59, 55, 69, 65], fill=(255, 255, 255, 255))
    
    # Laser slit
    draw.line([(32, 60), (96, 60)], fill=(255, 220, 230, 255), width=4)
    
    return im.resize((16, 16), Image.Resampling.LANCZOS)

if __name__ == "__main__":
    out_dir = "c:/programming vs code/ultron ai/Ultron-AI-Assistant-source-code/public/icons"
    
    # 128x128
    im128 = create_ultron_icon(128)
    im128.save(f"{out_dir}/icon-128.png")
    print("Saved icon-128.png")
    
    # 48x48
    im48 = create_ultron_icon(48)
    im48.save(f"{out_dir}/icon-48.png")
    print("Saved icon-48.png")
    
    # 32x32
    im32 = create_ultron_icon(32)
    im32.save(f"{out_dir}/icon-32.png")
    print("Saved icon-32.png")
    
    # 16x16 (dedicated toolbar render)
    im16 = create_16x16_icon()
    im16.save(f"{out_dir}/icon-16.png")
    print("Saved icon-16.png")
