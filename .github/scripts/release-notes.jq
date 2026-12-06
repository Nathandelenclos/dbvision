if length == 1 then .[0] else empty end
| objects
| .summary
| strings
| select(length <= 6000 and test("\\S"))
| select(
    ([scan("#[0-9]+") | ltrimstr("#")] - ($pulls | map(.number | tostring))) == []
  )
