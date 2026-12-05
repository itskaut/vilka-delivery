import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import jenkins.model.Jenkins
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition
import org.jenkinsci.plugins.workflow.job.WorkflowJob

def jenkins = Jenkins.get()
def realm = new HudsonPrivateSecurityRealm(false)
realm.createAccount('local-admin', UUID.randomUUID().toString())
jenkins.setSecurityRealm(realm)
def auth = new FullControlOnceLoggedInAuthorizationStrategy()
auth.setAllowAnonymousRead(false)
jenkins.setAuthorizationStrategy(auth)
jenkins.setNumExecutors(1)
jenkins.save()

def source = new File(System.getenv('VILKA_SOURCE'))
def job = jenkins.createProject(WorkflowJob, 'vilka')
job.setDefinition(new CpsFlowDefinition(new File(source, 'Jenkinsfile').getText('UTF-8'), true))
job.save()
Thread.start('vilka-verification') {
    def run = job.scheduleBuild2(0).get()
    new File(jenkins.getRootDir(), 'vilka-result').text = run.getResult().toString()
}
