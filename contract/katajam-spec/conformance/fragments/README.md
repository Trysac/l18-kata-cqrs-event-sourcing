# Fragments

`judging-setup.hurl.txt` is the common arrange step of scenarios 37-42 and 46, copied verbatim
into each file with `@P@` replaced by the scenario prefix (`kj37`, …). Hurl has no includes, and
every scenario must stay self-contained so it can run alone against any kata. The copy is checked
by `test/conformance-fragments.test.ts`: each listed file must contain the fragment exactly.

Setup: organizer `olga`; participants `ana` (team Pixel Foxes, submission `fox_sub`) and `ben`
(team Byte Owls, submission `owl_sub`); `cris` (participant without team, community rater); judge
`jude`. Jam `<prefix>-jam`: criteria fun (weight 2) and art (weight 1), `aiPolicy: allowed`; it
ends in phase `judging` with the clock at `2027-03-05T00:00:00Z`.
