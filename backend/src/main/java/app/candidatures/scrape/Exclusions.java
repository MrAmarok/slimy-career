package app.candidatures.scrape;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.regex.Pattern;

import app.candidatures.jobs.Skills;

/**
 * Mots à exclure : une offre dont le titre (et, si demandé, la description) contient l'un d'eux n'est pas enregistrée.
 * Comparaison sans tenir compte de la casse ni des accents, sur des mots entiers (« senior » n'attrape pas « seniorité »).
 */
public final class Exclusions {

    private final List<Pattern> patterns = new ArrayList<>();
    private final boolean inDescription;

    public Exclusions(Collection<String> words, boolean inDescription) {
        this.inDescription = inDescription;
        for (String w : words) {
            String folded = Skills.fold(w.strip());
            if (!folded.isEmpty()) {
                patterns.add(Pattern.compile("(?<![\\w])" + Pattern.quote(folded) + "(?![\\w])",
                        Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE | Pattern.UNICODE_CHARACTER_CLASS));
            }
        }
    }

    public boolean isEmpty() {
        return patterns.isEmpty();
    }

    public boolean excludes(String title, String description) {
        return matches(title) || (inDescription && matches(description));
    }

    private boolean matches(String text) {
        if (text == null || text.isEmpty() || patterns.isEmpty()) {
            return false;
        }
        String folded = Skills.fold(text);
        return patterns.stream().anyMatch(p -> p.matcher(folded).find());
    }
}
