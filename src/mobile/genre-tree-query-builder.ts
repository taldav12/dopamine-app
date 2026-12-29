import { Injectable } from '@angular/core';
import { SmartPlaylistRule } from '../app/services/playlist/smart-playlist-parser';
import { SmartPlaylistQueryBuilder } from '../app/services/playlist/smart-playlist-query-builder';
import { GenreTreeService } from './ui/genre-tree.service';

/** Finds the songs of a genre picked from the tree, however their files write it and the genres under it. */
@Injectable()
export class GenreTreeQueryBuilder extends SmartPlaylistQueryBuilder {
    public constructor(private genres: GenreTreeService) {
        super();
    }

    protected override buildRuleClause(rule: SmartPlaylistRule): string {
        if (rule.field !== 'genre' || rule.under === undefined || !(rule.operator === 'is' || rule.operator === 'isnot')) {
            return super.buildRuleClause(rule);
        }
        const spellings = this.genres.tree.spellingsOf(rule.value, rule.under === 'no');
        // Exactly as the library has them, so there's no need to compare without case or accents.
        const any = spellings.map((s) => `INSTR(t.Genres, ';${s.replace(/'/g, "''")};') > 0`).join(' OR ') || '0';
        return rule.operator === 'is' ? `(${any})` : `NOT COALESCE((${any}), 0)`;
    }
}
