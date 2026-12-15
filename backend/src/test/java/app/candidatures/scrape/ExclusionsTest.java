package app.candidatures.scrape;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class ExclusionsTest {

    @Test
    void titleIsMatchedOnWholeWordsWithoutCaseOrAccents() {
        var ex = new Exclusions(List.of("senior", "Commercial", "5 ans d'expérience"), false);
        assertThat(ex.excludes("Développeur SÉNIOR Java", null)).isTrue();
        assertThat(ex.excludes("Stage commercial", null)).isTrue();
        assertThat(ex.excludes("Stage DevOps", "Profil senior souhaité")).isFalse();   // la description n'est pas lue
        assertThat(ex.excludes("Seniorité valorisée", null)).isFalse();               // mot entier seulement
        assertThat(ex.excludes("Stage technico-commerciale", null)).isFalse();
    }

    @Test
    void descriptionIsReadWhenAsked() {
        var ex = new Exclusions(List.of("5 ans d'experience"), true);
        assertThat(ex.excludes("Développeur", "Vous avez 5 ans d'expérience minimum.")).isTrue();
        assertThat(new Exclusions(List.of(" "), true).isEmpty()).isTrue();
    }
}
