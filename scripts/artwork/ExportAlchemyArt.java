import java.awt.*;
import java.awt.image.*;
import java.io.*;
import java.nio.file.*;
import javax.imageio.ImageIO;

public class ExportAlchemyArt {
 public static void main(String[] args) throws Exception {
  float[][] offsets={{.53f,-.65f,.2f},{.65f,.1f,-.2f},{0,0,0},{-.83f,-.2f,.1f},{-.4f,0,0},{.08f,0,.05f},{.76f,.05f,-.11f},{.32f,-.1f,-.1f},{-.91f,-.2f,-.2f},{.53f,-.7f,-.35f}};
  Files.createDirectories(Path.of(args[1]));
  String tinted="all all_but_one all_right bar bend extreme_bend symmetric crook_top crook_bottom cross peace bulb bulb_markers bulb_tube_left bulb_tube_right bulb_tube_middle bottles_full bottles_small label_single label_double label_triple label_quadruple spout squirt squirt_sm star_chunks";
  for(File file:new File(args[0]).listFiles()) if(file.getName().endsWith(".png")) {
   BufferedImage im=ImageIO.read(file);String name=file.getName().replace(".png","");
   if(!(" "+tinted+" ").contains(" "+name+" ")) { Files.copy(file.toPath(),Path.of(args[1],file.getName()),StandardCopyOption.REPLACE_EXISTING);continue; }
   int w=im.getWidth(),h=im.getHeight();BufferedImage out=new BufferedImage(w,h*10,BufferedImage.TYPE_INT_ARGB);
   for(int c=0;c<10;c++){
    Tint color=new Tint(c,new Color(0x922226),new float[]{.07f,.7f,1},offsets[c]);
    for(int y=0;y<h;y++) for(int x=0;x<w;x++) {
     int p=im.getRGB(x,y);float[] hsv=Color.RGBtoHSB((p>>16)&255,(p>>8)&255,p&255,null);
     if(color.matches(hsv))p=(p&0xff000000)|(color.rgb(hsv)&0xffffff);
     out.setRGB(x,y+c*h,p);
    }
   }
   ImageIO.write(out,"png",Path.of(args[1],file.getName()).toFile());
  }
 }
static class Tint {
 float[] source,range,offset;
 Tint(int id, Color c, float[] r, float[] o) { source=Color.RGBtoHSB(c.getRed(),c.getGreen(),c.getBlue(),null);range=r;offset=o; }
 boolean matches(float[] hsv) { int d=Math.abs((int)(hsv[0]*32767)-(int)(source[0]*32767));return Math.min(d,32767-d)<=range[0]*32767&&Math.abs(hsv[1]-source[1])<=range[1]&&Math.abs(hsv[2]-source[2])<=range[2]; }
 int rgb(float[] hsv) {return Color.HSBtoRGB(hsv[0]+offset[0],Math.max(0,Math.min(1,hsv[1]+offset[1])),Math.max(0,Math.min(1,hsv[2]+offset[2])));}
 }
}
