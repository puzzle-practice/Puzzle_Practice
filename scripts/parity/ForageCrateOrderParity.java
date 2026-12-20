import com.threerings.piracy.puzzle.duty.forage.data.ForageBoard;
import java.lang.reflect.*;
import java.util.*;

/** Export the actual collection order and points from Ice build 20261217204917. */
public class ForageCrateOrderParity {
  public static void main(String[] args) throws Exception {
    Class<?> scorerClass = Class.forName("com.threerings.piracy.puzzle.duty.forage.i.d");
    Class<?> listenerClass = Class.forName("com.threerings.piracy.puzzle.duty.forage.i.o");
    Class<?> logicClass = Class.forName("com.threerings.piracy.puzzle.duty.forage.i.i");
    Method collect = logicClass.getDeclaredMethod("i", ForageBoard.class, scorerClass, listenerClass);
    collect.setAccessible(true);
    StringJoiner cases = new StringJoiner(",", "[", "]");
    for (int count = 1; count <= 3; count++) for (int code = 0; code < Math.pow(3, count); code++) {
      int[] widths = new int[count];
      int area = 0, span = 0, rest = code;
      for (int n = 0; n < count; n++) {
        int width = widths[n] = 1 + rest % 3;
        rest /= 3;
        area += width == 1 ? 1 : width * 2;
        span += width;
      }
      if (area > 9 || span > 7) continue;
      ForageBoard board = new ForageBoard(7, 10, 8);
      board.initializeSeed(42);
      board.reset();
      int x = 0;
      for (int n = 0; n < count; n++) {
        int width = widths[n], height = width == 1 ? 1 : 2;
        for (int dx = 0; dx < width; dx++) for (int dy = 0; dy < height; dy++) {
          int part = dy == 0 ? (dx == 0 ? 0 : 1) : 2;
          board.setPiece(x + dx, 9 - dy, 100 | part << 16 | n << 18 | (width - 1) << 20);
        }
        board.increaseCrates();
        board.increaseCrateArea(width * height);
        x += width;
      }
      List<String> awards = new ArrayList<>();
      Object listener = Proxy.newProxyInstance(listenerClass.getClassLoader(), new Class<?>[]{listenerClass}, (proxy, method, values) -> {
        if (method.getName().equals("s") && method.getParameterCount() == 3) awards.add("[" + values[1] + "," + values[2] + "]");
        return null;
      });
      Object scorer = scorerClass.getConstructor().newInstance();
      collect.invoke(null, board, scorer, listener);
      cases.add("{\"widths\":" + Arrays.toString(widths) + ",\"points\":" + scorerClass.getField("i").get(scorer) + ",\"awards\":[" + String.join(",", awards) + "]}");
    }
    System.out.println(cases);
  }
}
