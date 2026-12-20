import com.threerings.piracy.puzzle.crafting.weave.data.WeaveBoard;
import com.threerings.piracy.puzzle.crafting.weave.data.p;
import com.threerings.piracy.puzzle.crafting.weave.data.s;
import java.util.*;

/** Sparkle decay reference for Ice build 20261217204917; run against its yoclient-dop.jar. */
public class WeavingSparkleParity {
  static class Observer extends p {
    s result;
    public void i(s value) { result = value; }
  }
  static String grid(WeaveBoard board) {
    StringJoiner rows = new StringJoiner(",", "[", "]");
    for (int row = 0; row < 11; row++) rows.add(Arrays.toString(board.getRow(row)).replace(" ", ""));
    return rows.toString();
  }
  public static void main(String[] args) throws Exception {
    StringJoiner games = new StringJoiner(",", "[", "]");
    for (boolean fade : new boolean[]{false, true}) for (int difficulty : new int[]{4, 5, 8}) {
      long seed = 42;
      WeaveBoard board = new WeaveBoard(difficulty, fade);
      board.initializeSeed(seed);
      Random moves = new Random(seed + 99);
      String start = grid(board);
      StringJoiner steps = new StringJoiner(",", "[", "]");
      for (int step = 0; step < 100; step++) {
        List<Integer> legal = new ArrayList<>();
        for (int offset = 0; offset <= board.getMaxOffset(); offset++) if (board.isBattenableOffset(offset)) legal.add(offset);
        if (legal.isEmpty()) break;
        int offset = legal.get(moves.nextInt(legal.size()));
        Observer observer = new Observer();
        board.batten(offset, observer);
        StringJoiner stages = new StringJoiner(",", "[", "]");
        for (var stage : observer.result.i) {
          List<String> groups = new ArrayList<>();
          if (stage.right != null) for (var group : stage.right) {
            List<String> cells = new ArrayList<>();
            for (var cell : group) cells.add("[" + cell.left + "," + cell.right + "]");
            Collections.sort(cells);
            byte[] sparkles = group.sparklies.clone();
            Arrays.sort(sparkles);
            groups.add("{\"colour\":" + group.type + ",\"cells\":[" + String.join(",", cells) + "],\"sparkles\":" + Arrays.toString(sparkles) + "}");
          }
          Collections.sort(groups);
          stages.add("{\"reed\":" + stage.left + ",\"groups\":[" + String.join(",", groups) + "]}");
        }
        boolean complete = board.getGroupsCleared() >= board.getGroupsToComplete();
        boolean booched = observer.result.p;
        steps.add("{\"offset\":" + offset + ",\"board\":" + grid(board) + ",\"stages\":" + stages + ",\"complete\":" + complete + ",\"booched\":" + booched + "}");
        if (complete || booched) break;
      }
      games.add("{\"difficulty\":" + difficulty + ",\"seed\":\"" + seed + "\",\"sparklesFade\":" + fade + ",\"start\":" + start + ",\"steps\":" + steps + "}");
    }
    System.out.println(games);
  }
}
