// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Envoi en arrière-plan : Android le lance dès qu'il y a du réseau, application fermée ou non. */
public class SyncJob extends JobService {
    @Override
    public boolean onStartJob(final JobParameters params) {
        LectureSync.get(this).run(new LectureSync.Result() {
            @Override
            public void done(String code) {
                // pas de connexion : Android réessaiera un peu plus tard
                jobFinished(params, "offline".equals(code) || "server".equals(code));
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
