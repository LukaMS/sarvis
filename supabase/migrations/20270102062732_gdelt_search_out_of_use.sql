-- P7.60 (D-208, D-209): GDELT's search is out of use. Its Article List files (`gdelt-gal`) found more for every
-- scored company over the same three months, and they refuse nothing. `run gdelt` is refused from here on. The
-- row, its links and the code stay: set `enabled` to true to use it again.

update public.sources set enabled = false where key = 'gdelt' and enabled;
