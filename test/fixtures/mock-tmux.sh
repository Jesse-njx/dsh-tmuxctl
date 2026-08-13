#!/bin/sh
# Mock tmux for unit tests: records argv (base64 per arg, lossless) to
# $TMUXCTL_MOCK_LOG and returns canned -F output. No real tmux needed.
#
# Behaviour knobs (env):
#   TMUXCTL_MOCK_LOG            file to append argv blocks to
#   TMUXCTL_MOCK_NO_SERVER=1    every list/display command fails "no server running"
#   TMUXCTL_MOCK_CAPTURE        capture-pane stdout (default: canned two-line text)
#   TMUXCTL_MOCK_CAPTURE_FAIL=1 capture-pane exits 1 (pane gone)
#   TMUXCTL_MOCK_CURRENT_COMMAND  pane_current_command value (default: bash)
#   TMUXCTL_MOCK_PANE_DEAD        pane_dead value (default: 0)
#   TMUXCTL_MOCK_SPLIT             split-window -P -F output (default: %100\ts:0.1)
#   TMUXCTL_MOCK_KILL_FAIL=1      kill-* exits 1
if [ -n "$TMUXCTL_MOCK_LOG" ]; then
  printf '%s\n' '__ARGV_BEGIN__' >> "$TMUXCTL_MOCK_LOG"
  for a in "$@"; do
    printf '%s\n' "$(printf '%s' "$a" | base64)" >> "$TMUXCTL_MOCK_LOG"
  done
  printf '%s\n' '__ARGV_END__' >> "$TMUXCTL_MOCK_LOG"
fi

# Find the subcommand: the first non-flag arg (skipping -L <socket>).
sub=''
skip_next=0
for a in "$@"; do
  if [ "$skip_next" = "1" ]; then skip_next=0; continue; fi
  if [ -z "$sub" ]; then
    case "$a" in
      -L) skip_next=1 ;;
      -*) : ;;
      *) sub="$a" ;;
    esac
  fi
done

no_server() {
  echo "no server running on /tmp/tmux-501/default" >&2
  exit 1
}

case "$sub" in
  list-panes)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "dshtest	0	0	%11	80x24	bash	1"
    echo "dshtest	0	1	%12	80x24	top	0"
    ;;
  list-windows)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "dshtest	0	bash	1	2	tiled"
    ;;
  list-sessions)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "dshtest	2	0"
    ;;
  capture-pane)
    [ -n "$TMUXCTL_MOCK_CAPTURE_FAIL" ] && { echo "can't find pane" >&2; exit 1; }
    if [ -n "$TMUXCTL_MOCK_CAPTURE" ]; then
      printf '%s' "$TMUXCTL_MOCK_CAPTURE"
    else
      echo "line one of the pane"
      echo "line two of the pane"
    fi
    ;;
  display-message)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    fmt=''
    for a in "$@"; do
      case "$a" in
        '#{'*) fmt="$a" ;;
      esac
    done
    case "$fmt" in
      '#{pane_id}')
        # target is the arg after -t
        tgt=''
        prev=''
        for a in "$@"; do
          if [ "$prev" = "-t" ]; then tgt="$a"; fi
          prev="$a"
        done
        case "$tgt" in
          %*) echo "$tgt" ;;
          *) echo "%77" ;;
        esac
        ;;
      '#{pane_current_command}')
        echo "${TMUXCTL_MOCK_CURRENT_COMMAND:-bash}"
        ;;
      '#{pane_dead}')
        echo "${TMUXCTL_MOCK_PANE_DEAD:-0}"
        ;;
      *)
        echo "0"
        ;;
    esac
    ;;
  split-window)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "${TMUXCTL_MOCK_SPLIT:-%100	s:0.1}"
    ;;
  new-window)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "%200	dshtest:1.0"
    ;;
  new-session)
    [ -n "$TMUXCTL_MOCK_NO_SERVER" ] && no_server
    echo "%300	dsh-tmuxctl-x:0.0"
    ;;
  send-keys)
    exit 0
    ;;
  swap-pane)
    exit 0
    ;;
  kill-pane|kill-window|kill-session|kill-server)
    if [ -n "$TMUXCTL_MOCK_KILL_FAIL" ]; then
      echo "no such target" >&2
      exit 1
    fi
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
exit 0
