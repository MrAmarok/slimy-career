package app.candidatures.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class LoginThrottleTest {

    @Test
    void blocksOneClientAfterEightFailures() {
        LoginThrottle throttle = new LoginThrottle();
        for (int i = 0; i < 7; i++) {
            throttle.failed("1.2.3.4|alice", "alice");
        }
        assertThat(throttle.blocked("1.2.3.4|alice", "alice")).isFalse();
        throttle.failed("1.2.3.4|alice", "alice");
        assertThat(throttle.blocked("1.2.3.4|alice", "alice")).isTrue();
        assertThat(throttle.blocked("5.6.7.8|alice", "alice")).isFalse();   // compte pas encore freiné
    }

    /** Une adresse différente à chaque essai (ou un en-tête d'adresse falsifié) ne contourne plus le frein. */
    @Test
    void blocksAccountWhateverTheAddress() {
        LoginThrottle throttle = new LoginThrottle();
        for (int i = 0; i < 10; i++) {
            assertThat(throttle.blocked("10.0.0." + i + "|alice", "alice")).isFalse();
            throttle.failed("10.0.0." + i + "|alice", "alice");
        }
        assertThat(throttle.blocked("10.0.0.99|alice", "alice")).isTrue();
        assertThat(throttle.blocked("10.0.0.99|bob", "bob")).isFalse();      // les autres comptes ne sont pas touchés
    }

    @Test
    void successResetsCounters() {
        LoginThrottle throttle = new LoginThrottle();
        for (int i = 0; i < 10; i++) {
            throttle.failed("10.0.0." + i + "|alice", "alice");
        }
        throttle.succeeded("10.0.0.1|alice", "alice", 1);
        assertThat(throttle.blocked("10.0.0.99|alice", "alice")).isFalse();
    }

    @Test
    void blocksSecondFactorAfterFiveWrongCodes() {
        LoginThrottle throttle = new LoginThrottle();
        for (int i = 0; i < 4; i++) {
            throttle.codeFailed(42);
        }
        assertThat(throttle.codeBlocked(42)).isFalse();
        throttle.codeFailed(42);
        assertThat(throttle.codeBlocked(42)).isTrue();
        assertThat(throttle.codeBlocked(43)).isFalse();
        throttle.codeAccepted(42);
        assertThat(throttle.codeBlocked(42)).isFalse();
    }
}
